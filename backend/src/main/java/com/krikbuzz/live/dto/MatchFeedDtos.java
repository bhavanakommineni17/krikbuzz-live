package com.krikbuzz.live.dto;

import java.time.Instant;
import java.util.List;

public final class MatchFeedDtos {
    private MatchFeedDtos() {}

    public record FeedScoreDto(
            String inning,
            Integer runs,
            Integer wickets,
            Double overs
    ) {}

    public record FeedTeamDto(
            String name,
            String shortName,
            String logoUrl,
            String primaryColor
    ) {}

    public record FeedMatchDto(
            String id,
            String source,          // "INTERNAL" | "EXTERNAL_API"
            String title,
            String series,
            String matchType,       // e.g. "T20", "ODI", "TEST", "T20I"
            String category,        // "INTERNATIONAL" | "LEAGUE" | "DOMESTIC" | "SIMULATED"
            String gender,          // "MEN" | "WOMEN" | "UNKNOWN"
            String status,          // "LIVE" | "UPCOMING" | "COMPLETED"
            String statusText,
            String venue,
            String startTime,
            boolean simulated,
            boolean interactive,    // true when match supports /match/:id WebSocket centre
            FeedTeamDto teamA,
            FeedTeamDto teamB,
            List<FeedScoreDto> scores,
            String resultSummary,
            Long lastSeq,
            Instant updatedAt
    ) {}

    public record FeedCountsDto(int all, int live, int upcoming, int completed) {}

    public record ExternalApiStatusDto(
            boolean configured,
            String provider,
            String status,          // "OK" | "NOT_CONFIGURED" | "RATE_LIMITED" | "ERROR" | "DISABLED"
            String message,
            Instant lastFetchedAt,
            int cacheTtlSeconds,
            int returnedCount
    ) {}

    public record MatchFeedResponse(
            List<FeedMatchDto> matches,
            FeedCountsDto counts,
            ExternalApiStatusDto externalApi,
            Instant updatedAt
    ) {}
}
