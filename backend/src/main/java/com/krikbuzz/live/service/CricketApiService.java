package com.krikbuzz.live.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.live.dto.MatchDtos.MatchSummaryDto;
import com.krikbuzz.live.dto.MatchDtos.ScoreSummaryDto;
import com.krikbuzz.live.dto.MatchFeedDtos.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;

/**
 * Aggregates internal simulated/DB matches with live, upcoming, and completed
 * real-world cricket matches fetched server-side from an external Cricket API
 * (CricAPI / CricketData.org v1 format). API keys remain strictly server-side.
 */
@Service
public class CricketApiService {
    private static final Logger log = LoggerFactory.getLogger(CricketApiService.class);
    private static final Pattern WOMEN_PATTERN = Pattern.compile("\\b(women|women's|womens|wbbl|wpl|wt20|wodi|wtest|\\bw\\b)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern LEAGUE_PATTERN = Pattern.compile("\\b(ipl|bbl|psl|cpl|bpl|lpl|sa20|ilt20|mlc|wpl|wbbl|hundred|premier league|super league|t20 blast|big bash|franchise)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern INTL_PATTERN = Pattern.compile("\\b(t20i|odi|test|world cup|champions trophy|asia cup|ashes|international|tour of|bilateral|icc)\\b", Pattern.CASE_INSENSITIVE);

    private static final Set<String> INTERNATIONAL_TEAMS = Set.of(
            "india", "australia", "england", "pakistan", "south africa", "new zealand",
            "sri lanka", "bangladesh", "west indies", "afghanistan", "zimbabwe", "ireland",
            "netherlands", "scotland", "namibia", "nepal", "oman", "usa", "united states",
            "uae", "united arab emirates", "canada", "papua new guinea", "uganda", "kenya",
            "hong kong", "thailand", "jersey", "bermuda", "italy"
    );

    private final MatchService matchService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final boolean enabled;
    private final String apiKey;
    private final String baseUrl;
    private final int cacheTtlSeconds;
    private final int timeoutMs;

    private final ReentrantLock fetchLock = new ReentrantLock();
    private volatile CachedExternalData cache = new CachedExternalData(
            List.of(),
            new ExternalApiStatusDto(false, "cricketdata.org (v1)", "NOT_CONFIGURED",
                    "External cricket API key not configured", null, 30, 0),
            Instant.EPOCH
    );

    private record CachedExternalData(List<FeedMatchDto> matches, ExternalApiStatusDto status, Instant cachedAt) {}

    public CricketApiService(
            MatchService matchService,
            ObjectMapper objectMapper,
            @Value("${krikbuzz.cricket-api.enabled:true}") boolean enabled,
            @Value("${krikbuzz.cricket-api.key:}") String apiKey,
            @Value("${krikbuzz.cricket-api.base-url:https://api.cricapi.com/v1}") String baseUrl,
            @Value("${krikbuzz.cricket-api.cache-ttl-seconds:30}") int cacheTtlSeconds,
            @Value("${krikbuzz.cricket-api.timeout-ms:8000}") int timeoutMs) {
        this.matchService = matchService;
        this.objectMapper = objectMapper;
        this.enabled = enabled;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = (baseUrl == null || baseUrl.isBlank() ? "https://api.cricapi.com/v1" : baseUrl.trim()).replaceAll("/+$", "");
        this.cacheTtlSeconds = Math.max(10, cacheTtlSeconds);
        this.timeoutMs = Math.max(2000, timeoutMs);
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.min(5000, this.timeoutMs)))
                .build();
    }

    public MatchFeedResponse getMatchFeed() {
        List<FeedMatchDto> internalMatches = matchService.listMatches().stream()
                .map(this::fromInternalMatch)
                .toList();

        CachedExternalData external = getOrRefreshExternal();

        // Merge & deduplicate by id (preserve internal interactive matches first)
        Map<String, FeedMatchDto> deduped = new LinkedHashMap<>();
        for (FeedMatchDto m : internalMatches) deduped.put(m.id(), m);
        for (FeedMatchDto m : external.matches()) deduped.putIfAbsent(m.id(), m);

        List<FeedMatchDto> allMatches = new ArrayList<>(deduped.values());
        allMatches.sort(this::compareMatches);

        int live = 0, upcoming = 0, completed = 0;
        for (FeedMatchDto m : allMatches) {
            switch (m.status()) {
                case "LIVE" -> live++;
                case "UPCOMING" -> upcoming++;
                case "COMPLETED" -> completed++;
                default -> {}
            }
        }

        return new MatchFeedResponse(
                allMatches,
                new FeedCountsDto(allMatches.size(), live, upcoming, completed),
                external.status(),
                Instant.now()
        );
    }

    private CachedExternalData getOrRefreshExternal() {
        if (!enabled) {
            return new CachedExternalData(
                    List.of(),
                    new ExternalApiStatusDto(false, "cricketdata.org (v1)", "DISABLED",
                            "External cricket API integration is disabled (CRICKET_API_ENABLED=false).", null, cacheTtlSeconds, 0),
                    Instant.now()
            );
        }
        if (apiKey.isEmpty()) {
            return new CachedExternalData(
                    List.of(),
                    new ExternalApiStatusDto(false, "cricketdata.org (v1)", "NOT_CONFIGURED",
                            "CRICKET_API_KEY is not configured on the backend server. Only internal simulated match(es) are currently available.", null, cacheTtlSeconds, 0),
                    Instant.now()
            );
        }

        Instant now = Instant.now();
        CachedExternalData current = cache;
        if (Duration.between(current.cachedAt(), now).getSeconds() < cacheTtlSeconds && current.cachedAt() != Instant.EPOCH) {
            return current;
        }

        if (!fetchLock.tryLock()) {
            return current;
        }
        try {
            current = cache;
            if (Duration.between(current.cachedAt(), Instant.now()).getSeconds() < cacheTtlSeconds && current.cachedAt() != Instant.EPOCH) {
                return current;
            }
            CachedExternalData refreshed = fetchFromExternalApi();
            cache = refreshed;
            return refreshed;
        } finally {
            fetchLock.unlock();
        }
    }

    private CachedExternalData fetchFromExternalApi() {
        Instant now = Instant.now();
        Map<String, FeedMatchDto> merged = new LinkedHashMap<>();
        String lastStatusMsg = null;
        boolean rateLimited = false;
        boolean anySuccess = false;

        // Fetch both currentMatches (live + recent scores) and matches (upcoming/completed schedule)
        String[] endpoints = {"/currentMatches", "/matches"};
        for (String endpoint : endpoints) {
            try {
                String url = baseUrl + endpoint + "?apikey=" + java.net.URLEncoder.encode(apiKey, java.nio.charset.StandardCharsets.UTF_8) + "&offset=0";
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(Duration.ofMillis(timeoutMs))
                        .header("Accept", "application/json")
                        .GET()
                        .build();
                HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 429) {
                    rateLimited = true;
                    lastStatusMsg = "External cricket API rate limit reached (HTTP 429). Serving cached results where available.";
                    log.warn("Cricket API returned HTTP 429 on {}", endpoint);
                    continue;
                }
                if (res.statusCode() != 200) {
                    lastStatusMsg = "External cricket API returned HTTP " + res.statusCode() + " on " + endpoint;
                    log.warn("Cricket API returned HTTP {} on {}", res.statusCode(), endpoint);
                    continue;
                }

                JsonNode root = objectMapper.readTree(res.body());
                if (root.has("status") && "failure".equalsIgnoreCase(root.path("status").asText())) {
                    String reason = root.path("reason").asText("API returned failure status");
                    if (reason.toLowerCase(Locale.ROOT).contains("limit") || reason.toLowerCase(Locale.ROOT).contains("hits")) {
                        rateLimited = true;
                    }
                    lastStatusMsg = reason;
                    log.warn("Cricket API failure on {}: {}", endpoint, reason);
                    continue;
                }

                JsonNode data = root.path("data");
                if (data.isArray()) {
                    anySuccess = true;
                    for (JsonNode item : data) {
                        FeedMatchDto dto = parseCricApiMatch(item, now);
                        if (dto != null) {
                            // Prefer richer score object from currentMatches when merging
                            FeedMatchDto existing = merged.get(dto.id());
                            if (existing == null || (existing.scores().isEmpty() && !dto.scores().isEmpty())) {
                                merged.put(dto.id(), dto);
                            }
                        }
                    }
                }
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                lastStatusMsg = "External cricket API request interrupted.";
                break;
            } catch (Exception ex) {
                lastStatusMsg = "Unable to reach external cricket API: " + ex.getClass().getSimpleName();
                log.warn("Cricket API request failed on {}: {}", endpoint, ex.getMessage());
            }
        }

        if (anySuccess) {
            List<FeedMatchDto> list = new ArrayList<>(merged.values());
            String statusCode = rateLimited ? "RATE_LIMITED" : "OK";
            String msg = list.isEmpty()
                    ? "Connected to cricketdata.org, but no matches were returned for the current query window."
                    : (lastStatusMsg != null ? lastStatusMsg : "Live data fetched from cricketdata.org.");
            return new CachedExternalData(
                    list,
                    new ExternalApiStatusDto(true, "cricketdata.org (v1)", statusCode, msg, now, cacheTtlSeconds, list.size()),
                    now
            );
        }

        // Fall back to stale cache if available so users still see last good matches
        if (!cache.matches().isEmpty()) {
            return new CachedExternalData(
                    cache.matches(),
                    new ExternalApiStatusDto(true, "cricketdata.org (v1)", rateLimited ? "RATE_LIMITED" : "ERROR",
                            (lastStatusMsg != null ? lastStatusMsg : "External API error") + " Showing last cached matches.",
                            cache.status().lastFetchedAt(), cacheTtlSeconds, cache.matches().size()),
                    now
            );
        }

        return new CachedExternalData(
                List.of(),
                new ExternalApiStatusDto(true, "cricketdata.org (v1)", rateLimited ? "RATE_LIMITED" : "ERROR",
                        lastStatusMsg != null ? lastStatusMsg : "Failed to fetch matches from external cricket API.",
                        null, cacheTtlSeconds, 0),
                now
        );
    }

    FeedMatchDto parseCricApiMatch(JsonNode node, Instant fetchedAt) {
        String rawId = node.path("id").asText("").trim();
        if (rawId.isEmpty()) return null;
        String id = "ext-" + rawId;

        String name = node.path("name").asText("").trim();
        String matchType = node.path("matchType").asText("").trim().toUpperCase(Locale.ROOT);
        String statusText = node.path("status").asText("").trim();
        String venue = node.path("venue").asText("").trim();
        String dateTimeGmt = node.path("dateTimeGMT").asText(node.path("date").asText("")).trim();
        String series = node.path("series_id").isMissingNode() ? "" : node.path("series_id").asText("");
        if (name.contains(",")) {
            series = name.substring(name.indexOf(',') + 1).trim();
        }

        boolean matchStarted = node.path("matchStarted").asBoolean(false);
        boolean matchEnded = node.path("matchEnded").asBoolean(false);
        String status = normalizeStatus(matchStarted, matchEnded, statusText, dateTimeGmt, fetchedAt);

        List<FeedTeamDto> teams = parseTeams(node, name);
        FeedTeamDto teamA = teams.size() > 0 ? teams.get(0) : new FeedTeamDto("Team A", "TMA", null, "#1D4ED8");
        FeedTeamDto teamB = teams.size() > 1 ? teams.get(1) : new FeedTeamDto("Team B", "TMB", null, "#0F766E");

        List<FeedScoreDto> scores = new ArrayList<>();
        JsonNode scoreArr = node.path("score");
        if (scoreArr.isArray()) {
            for (JsonNode s : scoreArr) {
                scores.add(new FeedScoreDto(
                        s.path("inning").asText("Innings"),
                        s.hasNonNull("r") ? s.get("r").asInt() : null,
                        s.hasNonNull("w") ? s.get("w").asInt() : null,
                        s.hasNonNull("o") ? s.get("o").asDouble() : null
                ));
            }
        }

        String combined = (name + " " + series + " " + matchType + " " + teamA.name() + " " + teamB.name()).trim();
        String gender = WOMEN_PATTERN.matcher(combined).find() ? "WOMEN" : "MEN";
        String category = classifyCategory(matchType, combined, teamA.name(), teamB.name());

        return new FeedMatchDto(
                id,
                "EXTERNAL_API",
                name.isEmpty() ? (teamA.name() + " vs " + teamB.name()) : name,
                series.isEmpty() ? null : series,
                matchType.isEmpty() ? "MATCH" : matchType,
                category,
                gender,
                status,
                statusText.isEmpty() ? status : statusText,
                venue.isEmpty() ? null : venue,
                dateTimeGmt.isEmpty() ? null : normalizeIso(dateTimeGmt),
                false,
                false,
                teamA,
                teamB,
                scores,
                "COMPLETED".equals(status) ? statusText : null,
                null,
                fetchedAt
        );
    }

    private List<FeedTeamDto> parseTeams(JsonNode node, String matchName) {
        List<FeedTeamDto> out = new ArrayList<>();
        JsonNode teamInfo = node.path("teamInfo");
        if (teamInfo.isArray() && !teamInfo.isEmpty()) {
            for (JsonNode t : teamInfo) {
                String tName = t.path("name").asText("").trim();
                String shortName = t.path("shortname").asText("").trim();
                String img = t.path("img").asText("").trim();
                if (!tName.isEmpty()) {
                    out.add(new FeedTeamDto(tName, shortName.isEmpty() ? abbreviate(tName) : shortName, img.isEmpty() ? null : img, "#1D4ED8"));
                }
            }
            if (out.size() >= 2) return out;
        }
        JsonNode teamsNode = node.path("teams");
        if (teamsNode.isArray()) {
            for (JsonNode t : teamsNode) {
                String tName = t.asText("").trim();
                if (!tName.isEmpty()) {
                    out.add(new FeedTeamDto(tName, abbreviate(tName), null, "#1D4ED8"));
                }
            }
            if (out.size() >= 2) return out;
        }
        if (matchName.contains(" vs ")) {
            String left = matchName.split(",")[0];
            String[] parts = left.split(" vs ", 2);
            if (parts.length == 2) {
                out.add(new FeedTeamDto(parts[0].trim(), abbreviate(parts[0].trim()), null, "#1D4ED8"));
                out.add(new FeedTeamDto(parts[1].trim(), abbreviate(parts[1].trim()), null, "#0F766E"));
            }
        }
        return out;
    }

    static String normalizeStatus(boolean matchStarted, boolean matchEnded, String statusText, String dateTimeGmt, Instant now) {
        String s = statusText == null ? "" : statusText.toLowerCase(Locale.ROOT);
        if (matchEnded || s.contains(" won ") || s.contains("won by") || s.contains("match tied") || s.contains("draw")
                || s.contains("no result") || s.contains("abandoned") || s.contains("cancelled") || s.contains("canceled")
                || s.contains("completed") || s.contains("result:")) {
            return "COMPLETED";
        }
        if (matchStarted || s.contains("live") || s.contains("opt to") || s.contains("elected to")
                || s.contains("innings break") || s.contains("need ") || s.contains("trail by")
                || s.contains("lead by") || s.contains("stumps") || s.contains("day ")
                || s.contains("lunch") || s.contains("tea") || s.contains("rain delay")) {
            return "LIVE";
        }
        if (s.contains("not started") || s.contains("starts at") || s.contains("upcoming") || s.contains("scheduled") || s.contains("fixture")) {
            return "UPCOMING";
        }
        if (dateTimeGmt != null && !dateTimeGmt.isBlank()) {
            try {
                Instant start = Instant.parse(normalizeIso(dateTimeGmt));
                if (start.isAfter(now)) return "UPCOMING";
            } catch (Exception ignored) {}
        }
        return "UPCOMING";
    }

    static String classifyCategory(String matchType, String combinedText, String teamA, String teamB) {
        if (LEAGUE_PATTERN.matcher(combinedText).find()) return "LEAGUE";
        String a = stripGenderSuffix(teamA).toLowerCase(Locale.ROOT);
        String b = stripGenderSuffix(teamB).toLowerCase(Locale.ROOT);
        if (INTERNATIONAL_TEAMS.contains(a) && INTERNATIONAL_TEAMS.contains(b)) return "INTERNATIONAL";
        if (INTL_PATTERN.matcher(combinedText).find() && (INTERNATIONAL_TEAMS.contains(a) || INTERNATIONAL_TEAMS.contains(b))) {
            return "INTERNATIONAL";
        }
        if ("TEST".equals(matchType) || "ODI".equals(matchType) || "T20I".equals(matchType)) return "INTERNATIONAL";
        return "DOMESTIC";
    }

    private static String stripGenderSuffix(String name) {
        if (name == null) return "";
        return name.replaceAll("(?i)\\s+(women|women's|womens|w|u19|a)$", "").trim();
    }

    private static String normalizeIso(String raw) {
        String s = raw.trim();
        if (s.matches("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}$")) return s + "Z";
        if (s.matches("^\\d{4}-\\d{2}-\\d{2}$")) return s + "T00:00:00Z";
        return s;
    }

    private static String abbreviate(String name) {
        String[] parts = name.trim().split("\\s+");
        if (parts.length == 1) return parts[0].substring(0, Math.min(3, parts[0].length())).toUpperCase(Locale.ROOT);
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (!p.isEmpty() && Character.isLetter(p.charAt(0))) sb.append(Character.toUpperCase(p.charAt(0)));
            if (sb.length() == 4) break;
        }
        return sb.length() >= 2 ? sb.toString() : name.substring(0, Math.min(3, name.length())).toUpperCase(Locale.ROOT);
    }

    private FeedMatchDto fromInternalMatch(MatchSummaryDto m) {
        ScoreSummaryDto sc = m.currentScore();
        List<FeedScoreDto> scores = new ArrayList<>();
        if (sc != null) {
            scores.add(new FeedScoreDto(
                    sc.battingTeam() + " Innings " + sc.inningsNumber(),
                    sc.runs(),
                    sc.wickets(),
                    parseOversDouble(sc.overs())
            ));
        }
        String statusText = m.resultSummary() != null && !m.resultSummary().isBlank()
                ? m.resultSummary()
                : ("LIVE".equals(m.status()) && sc != null
                        ? String.format("%s %d/%d (%s ov) • CRR %.2f", sc.battingTeamShort(), sc.runs(), sc.wickets(), sc.overs(), sc.currentRunRate())
                        : m.status());
        return new FeedMatchDto(
                m.id(),
                "INTERNAL",
                m.title(),
                m.simulated() ? "Krikbuzz Live Simulator (Demo T20)" : "Krikbuzz Match Centre",
                "T20",
                m.simulated() ? "SIMULATED" : "INTERNATIONAL",
                "MEN",
                normalizeInternalStatus(m.status()),
                statusText,
                "Virtual Stadium (Live Engine)",
                m.updatedAt() != null ? m.updatedAt().toString() : null,
                m.simulated(),
                true,
                new FeedTeamDto(m.teamA().name(), m.teamA().shortName(), null, m.teamA().primaryColor()),
                new FeedTeamDto(m.teamB().name(), m.teamB().shortName(), null, m.teamB().primaryColor()),
                scores,
                m.resultSummary(),
                m.lastSeq(),
                m.updatedAt()
        );
    }

    private String normalizeInternalStatus(String raw) {
        if (raw == null) return "LIVE";
        return switch (raw.trim().toUpperCase(Locale.ROOT)) {
            case "COMPLETED", "FINISHED", "ENDED" -> "COMPLETED";
            case "UPCOMING", "SCHEDULED" -> "UPCOMING";
            default -> "LIVE";
        };
    }

    private Double parseOversDouble(String overs) {
        if (overs == null || overs.isBlank()) return 0.0;
        try { return Double.parseDouble(overs); } catch (Exception e) { return 0.0; }
    }

    private int compareMatches(FeedMatchDto a, FeedMatchDto b) {
        int statusRank = rankStatus(a.status()) - rankStatus(b.status());
        if (statusRank != 0) return statusRank;
        if (a.interactive() != b.interactive()) return a.interactive() ? -1 : 1;
        String ta = a.startTime() == null ? "" : a.startTime();
        String tb = b.startTime() == null ? "" : b.startTime();
        if ("UPCOMING".equals(a.status())) return ta.compareTo(tb);
        return tb.compareTo(ta);
    }

    private int rankStatus(String status) {
        return switch (status) {
            case "LIVE" -> 0;
            case "UPCOMING" -> 1;
            default -> 2;
        };
    }
}
