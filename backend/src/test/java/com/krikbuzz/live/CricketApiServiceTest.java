package com.krikbuzz.live;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.krikbuzz.live.dto.MatchDtos.MatchSummaryDto;
import com.krikbuzz.live.dto.MatchDtos.ScoreSummaryDto;
import com.krikbuzz.live.dto.MatchDtos.TeamDto;
import com.krikbuzz.live.dto.MatchFeedDtos.FeedMatchDto;
import com.krikbuzz.live.dto.MatchFeedDtos.MatchFeedResponse;
import com.krikbuzz.live.service.CricketApiService;
import com.krikbuzz.live.service.MatchService;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CricketApiServiceTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void returnsSimulatedShowcaseFixturesInDemoModeAlongsideInternalDemoMatch() {
        MatchService matchService = mock(MatchService.class);
        MatchSummaryDto demo = new MatchSummaryDto(
                "demo", "India vs Australia — Simulated T20 Match",
                new TeamDto(1L, "India", "IND", "IND", "#1D4ED8"),
                new TeamDto(2L, "Australia", "AUS", "AUS", "#CA8A04"),
                "LIVE", 1, 1, 1L, 12L, 20, true, null,
                new ScoreSummaryDto(1L, 1, 1, "India", "IND", "Australia", "AUS", 24, 1, 12, "2.0", 12.0, null, null, 108, 1, "IN_PROGRESS"),
                Instant.now());
        when(matchService.listMatches()).thenReturn(List.of(demo));

        CricketApiService service = new CricketApiService(matchService, mapper, true, "", "https://api.cricapi.com/v1", 30, 5000);
        MatchFeedResponse feed = service.getMatchFeed();

        assertTrue(feed.matches().size() >= 10);
        assertTrue(feed.counts().live() >= 2);
        assertTrue(feed.counts().upcoming() >= 3);
        assertTrue(feed.counts().completed() >= 3);
        assertFalse(feed.externalApi().configured());
        assertEquals("DEMO_MODE", feed.externalApi().status());
        assertTrue(feed.matches().stream().allMatch(FeedMatchDto::simulated));
    }

    @Test
    void parsesExternalInternationalLeagueDomesticAndWomenMatches() throws Exception {
        MatchService matchService = mock(MatchService.class);
        when(matchService.listMatches()).thenReturn(List.of());
        CricketApiService service = new CricketApiService(matchService, mapper, true, "", "https://api.cricapi.com/v1", 30, 5000);

        String sample = """
                {
                  "id": "abc-123",
                  "name": "England Women vs South Africa Women, 2nd T20I",
                  "matchType": "t20",
                  "status": "England Women won by 6 wickets",
                  "venue": "Lord's, London",
                  "dateTimeGMT": "2026-12-26T14:00:00",
                  "teams": ["England Women", "South Africa Women"],
                  "score": [
                    { "r": 148, "w": 6, "o": 20.0, "inning": "South Africa Women Inning 1" },
                    { "r": 150, "w": 4, "o": 18.4, "inning": "England Women Inning 1" }
                  ],
                  "matchStarted": true,
                  "matchEnded": true
                }
                """;
        JsonNode node = mapper.readTree(sample);
        var method = CricketApiService.class.getDeclaredMethod("parseCricApiMatch", JsonNode.class, Instant.class);
        method.setAccessible(true);
        FeedMatchDto dto = (FeedMatchDto) method.invoke(service, node, Instant.parse("2026-12-27T00:00:00Z"));

        assertEquals("ext-abc-123", dto.id());
        assertEquals("EXTERNAL_API", dto.source());
        assertEquals("COMPLETED", dto.status());
        assertEquals("WOMEN", dto.gender());
        assertEquals("INTERNATIONAL", dto.category());
        assertEquals(2, dto.scores().size());
        assertFalse(dto.simulated());
        assertFalse(dto.interactive());
    }

    @Test
    void categorizesUpcomingAndLiveMatchesFromApiFields() throws Exception {
        MatchService matchService = mock(MatchService.class);
        when(matchService.listMatches()).thenReturn(List.of());
        CricketApiService service = new CricketApiService(matchService, mapper, true, "", "https://api.cricapi.com/v1", 30, 5000);

        String upcomingJson = """
                {
                  "id": "up-1",
                  "name": "Mumbai Indians vs Chennai Super Kings, IPL 2027",
                  "matchType": "t20",
                  "status": "Match not started",
                  "dateTimeGMT": "2027-04-02T14:00:00",
                  "teams": ["Mumbai Indians", "Chennai Super Kings"],
                  "matchStarted": false,
                  "matchEnded": false
                }
                """;
        String liveJson = """
                {
                  "id": "lv-1",
                  "name": "Yorkshire vs Lancashire, County Championship",
                  "matchType": "test",
                  "status": "Yorkshire lead by 42 runs",
                  "dateTimeGMT": "2026-12-27T10:00:00",
                  "teams": ["Yorkshire", "Lancashire"],
                  "matchStarted": true,
                  "matchEnded": false
                }
                """;
        var method = CricketApiService.class.getDeclaredMethod("parseCricApiMatch", JsonNode.class, Instant.class);
        method.setAccessible(true);
        Instant now = Instant.parse("2026-12-27T12:00:00Z");

        FeedMatchDto up = (FeedMatchDto) method.invoke(service, mapper.readTree(upcomingJson), now);
        FeedMatchDto lv = (FeedMatchDto) method.invoke(service, mapper.readTree(liveJson), now);

        assertEquals("UPCOMING", up.status());
        assertEquals("LEAGUE", up.category());
        assertEquals("LIVE", lv.status());
        assertEquals("INTERNATIONAL", lv.category()); // TEST defaults to INTERNATIONAL when not league
    }
}
