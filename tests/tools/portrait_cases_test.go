package arena

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"testing"

	"mahjong/src/constant"
	"mahjong/src/converter"
	"mahjong/src/domain/entity"
	"mahjong/src/domain/rule"
	"mahjong/src/domain/value"
	"mahjong/src/protocol/httpapi"
	"mahjong/src/service/bot"
	svchand "mahjong/src/service/hand"
	svctable "mahjong/src/service/table"
)

type portraitSource struct {
	Seed          int64  `json:"seed"`
	Actions       int    `json:"actions"`
	Step          int    `json:"step"`
	Kind          string `json:"kind"`
	Policy        string `json:"policy"`
	PhysicalTiles int    `json:"physicalTiles"`
	MaxCopies     int    `json:"maxCopies"`
	WinTiles      int    `json:"winTiles"`
}
type portraitCase struct {
	Name   string                `json:"name"`
	Stage  string                `json:"stage"`
	Source portraitSource        `json:"source"`
	View   *httpapi.TableViewDTO `json:"view"`
}
type portraitBucket struct {
	name, stage string
	score       int
	snapshot    *portraitCase
}

// TestCollectPortraitEngineCases replays ordinary physical hands and exports the
// actual TableView DTOs observed at the most demanding states. Seeded walls,
// mechanical legal choices and full Sichuan scoring keep the sample repeatable.
// Run via Go -overlay against src/service/bot/arena in the backend checkout.
func TestCollectPortraitEngineCases(t *testing.T) {
	output := os.Getenv("PORTRAIT_ENGINE_CASES")
	if output == "" {
		t.Skip("set PORTRAIT_ENGINE_CASES to export browser fixtures")
	}

	rows := []*portraitBucket{
		{name: "engine-competing-hu-pong", stage: "多人争同一张牌"},
		{name: "engine-rob-added-kong", stage: "补杠与抢杠胡"},
		{name: "engine-self-turn-branches", stage: "自摸与杠牌并行选项"},
		{name: "engine-pong-near-wall-end", stage: "接近牌墙末尾仍可碰牌"},
		{name: "engine-last-draw-wide-rivers", stage: "最后一摸与密集牌河"},
		{name: "engine-single-winner-dense-table", stage: "一家胡后继续打"},
		{name: "engine-two-winners-dense-table", stage: "两家已胡与双长河"},
		{name: "engine-four-melds-before-discard", stage: "四组副露后的出牌"},
		{name: "engine-most-melds-live", stage: "多家副露同时展示"},
		{name: "engine-wall-exhausted-settlement", stage: "牌墙耗尽与查听牌"},
		{name: "engine-three-winners-settlement", stage: "三家胡牌结算"},
		{name: "engine-fan-dense-settlement", stage: "真实多番型结算"},
		{name: "engine-hu-kong-pong-options", stage: "同一家可碰杠胡"},
		{name: "engine-kong-replacement-turn", stage: "多组副露后的杠后补牌"},
		{name: "engine-rob-kong-resolved", stage: "实际抢杠胡后"},
	}
	projector := svctable.NewProjector(func(_ context.Context, ids []int64) (map[int64]*entity.User, value.Error) {
		names := [4]string{"小雷", "阿哲", "阿青", "小北"}
		avatars := [4]string{"2", "6", "1", "0"}
		users := make(map[int64]*entity.User, len(ids))
		for _, id := range ids {
			users[id] = &entity.User{Id: id, Nickname: names[id-1], Avatar: avatars[id-1]}
		}
		return users, nil
	}, nil)
	limit := 5000
	if value := os.Getenv("PORTRAIT_ENGINE_SEEDS"); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil || parsed < 1 {
			t.Fatalf("invalid PORTRAIT_ENGINE_SEEDS %q", value)
		}
		limit = parsed
	}
	for seed := int64(1); seed <= int64(limit); seed++ {
		playPortraitHand(t, seed, func(g *game) {
			h := g.table.Hand
			lowestRiver, highestRiver := constant.WallSize, 0
			totalMelds, maxMelds := 0, 0
			acting := h.ActingSeat
			for seat, player := range h.Players {
				totalMelds += len(player.Melds)
				maxMelds = max(maxMelds, len(player.Melds))
				if !player.Won {
					lowestRiver = min(lowestRiver, len(h.Discards[seat]))
					highestRiver = max(highestRiver, len(h.Discards[seat]))
				}
			}

			record := func(index, score, viewer int) {
				row := rows[index]
				if score <= row.score {
					return
				}
				snap := portraitProjection(t, projector, g, viewer)
				snap.Name = row.name
				snap.Stage = row.stage
				row.score = score
				row.snapshot = &snap
			}
			for _, win := range h.Wins {
				if win.RobKong && win.At == g.now {
					record(14, h.WonCount()*100+h.DiscardCount(), win.Seat)
				}
			}
			if window := h.ClaimWindow; window != nil {
				hu, pong := 0, 0
				viewer := window.Eligible[0]
				for _, seat := range window.Eligible {
					hasHu, hasPong, hasKong := false, false, false
					for _, option := range window.Options[seat] {
						switch option.Kind {
						case constant.ClaimKindHu:
							hu++
							viewer = seat
							hasHu = true
						case constant.ClaimKindPong:
							pong++
							hasPong = true
						case constant.ClaimKindKong:
							hasKong = true
						}
					}
					if hasHu && hasPong && hasKong {
						record(12, len(window.Eligible)*100+h.DiscardCount(), seat)
					}
				}
				if hu > 0 && pong > 0 {
					record(0, hu*1000+pong*100+len(window.Eligible)*10+h.DiscardCount(), viewer)
				}
				if window.RobKong {
					record(1, hu*1000+h.DiscardCount(), viewer)
				}
				if pong > 0 && h.Wall.Remaining() <= 5 {
					record(3, 1+(5-h.Wall.Remaining())*100+h.DiscardCount(), viewer)
				}
			}
			if h.Phase == constant.HandPhasePlaying && acting >= 0 {
				if len(h.TurnOptions) >= 2 {
					hu := 0
					for _, option := range h.TurnOptions {
						if option.Kind == constant.ClaimKindHu {
							hu++
						}
					}
					record(2, hu*1000+len(h.TurnOptions)*100+h.DiscardCount(), acting)
				}
				if h.Wall.Remaining() == 0 && h.WonCount() == 0 {
					record(4, h.DiscardCount()*100+lowestRiver*2+highestRiver, acting)
				}
				if h.WonCount() == 1 {
					record(5, h.DiscardCount()*100+lowestRiver*2+highestRiver, acting)
				}
				if h.WonCount() == 2 {
					// View as an early winner so the long active rivers can appear
					// opposite or beside the hand without revealing other hands.
					record(6, lowestRiver*100+highestRiver*3+totalMelds, h.Wins[0].Seat)
				}
				if len(h.Players[acting].Melds) == 4 {
					record(7, h.DiscardCount()+1, acting)
				}
				if maxMelds >= 3 && totalMelds >= 8 {
					record(8, totalMelds*100+h.DiscardCount(), acting)
				}
				if h.AfterKongSeat == acting && len(h.Players[acting].Melds) >= 2 {
					record(13, len(h.Players[acting].Melds)*1000+len(h.TurnOptions)*100+h.DiscardCount(), acting)
				}
			}
			if h.Phase != constant.HandPhaseEnded {
				return
			}
			settlement := g.settle.LastSettlement(h.Id)
			fanKinds, highestFanKinds, totalFan := 0, 0, 0
			for _, winner := range h.Wins {
				fanKinds += len(winner.Fans)
				highestFanKinds = max(highestFanKinds, len(winner.Fans))
				totalFan += int(winner.FanTotal)
			}
			if h.EndReason == constant.HandEndReasonWallEmpty {
				waits := 0
				for _, entry := range settlement.Entries {
					waits += len(entry.Tings)
				}
				record(9, waits*100+totalMelds*6+h.DiscardCount(), h.DealerSeat)
			}
			if h.WonCount() == 3 {
				record(10, totalMelds*100+highestFanKinds*10+fanKinds, h.DealerSeat)
			}
			if h.WonCount() > 0 {
				record(11, highestFanKinds*100+fanKinds*10+totalFan, h.Wins[0].Seat)
			}
		})
	}

	cases := make([]portraitCase, 0, len(rows))
	for _, row := range rows {
		if row.snapshot == nil {
			t.Logf("not observed: %s", row.name)
			continue
		}
		cases = append(cases, *row.snapshot)
		t.Logf("%s seed=%d step=%d score=%d", row.name, row.snapshot.Source.Seed, row.snapshot.Source.Actions, row.score)
	}
	if len(cases) < 8 {
		t.Fatalf("collected only %d engine cases", len(cases))
	}
	out, err := os.Create(output)
	if err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	fmt.Fprint(out, "[\n")
	encoder := json.NewEncoder(out)
	encoder.SetEscapeHTML(false)
	for index, snapshot := range cases {
		if index != 0 {
			fmt.Fprint(out, ",")
		}
		if err := encoder.Encode(snapshot); err != nil {
			t.Fatal(err)
		}
	}
	fmt.Fprint(out, "]\n")
}

// The collector accepts offers supplied by the rules engine and uses a simple
// deterministic discard preference to exercise fully reachable open hands.
type portraitMeldCollector struct{}

func (portraitMeldCollector) Decide(ctx context.Context, obs bot.Observation) (bot.Decision, error) {
	var options []entity.ClaimOption
	if obs.CurrentClaimWindow != nil {
		options = obs.CurrentClaimWindow.MyOptions
	} else {
		options = obs.TurnOptions
	}
	for _, kind := range []constant.ClaimKind{constant.ClaimKindHu, constant.ClaimKindConcealedKong, constant.ClaimKindAddedKong, constant.ClaimKindKong, constant.ClaimKindPong} {
		for _, option := range options {
			if option.Kind != kind {
				continue
			}
			task := bot.TaskKindTurn
			if obs.CurrentClaimWindow != nil {
				task = bot.TaskKindClaim
			}
			return bot.Decision{Kind: task, ClaimKind: kind, Tile: option.Tile}, nil
		}
	}
	if obs.Phase != constant.HandPhasePlaying {
		return (Mechanical{}).Decide(ctx, obs)
	}
	counts := make(map[entity.Tile]int)
	for _, tile := range obs.OwnTiles {
		counts[tile]++
	}
	best := obs.OwnTiles[0]
	score := func(tile entity.Tile) int {
		if obs.OwnHasDingque && tile.Suit == obs.OwnDingqueSuit {
			return -100
		}
		value := (counts[tile] - 1) * 7
		for offset := -2; offset <= 2; offset++ {
			if offset != 0 && counts[entity.Tile{Suit: tile.Suit, Rank: tile.Rank + constant.Rank(offset)}] > 0 {
				if offset == -1 || offset == 1 {
					value += 4
				} else {
					value += 2
				}
			}
		}
		if tile.Rank == 1 || tile.Rank == 9 {
			value--
		}
		return value
	}
	for _, tile := range obs.OwnTiles[1:] {
		if score(tile) < score(best) {
			best = tile
		}
	}
	return bot.Decision{Kind: bot.TaskKindTurn, Tile: best}, nil
}

func playPortraitHand(t *testing.T, seed int64, observe func(*game)) {
	t.Helper()
	config := normalizeConfig(GameConfig{Seed: seed, Deterministic: true})
	rules := rule.NewSichuan()
	settle := svchand.NewSettleService(rules)
	var deciders [constant.SeatCount]bot.Decider
	for seat := range deciders {
		deciders[seat] = portraitMeldCollector{}
	}
	g := &game{
		config: config, rules: rules, table: newTable(config),
		start: svchand.NewStartService(func() (*entity.Wall, svchand.Error) {
			wall := entity.NewWall()
			wall.ShuffleWith(seed)
			return wall, nil
		}),
		actions: svchand.NewActionService(rules, settle), settle: settle, deciders: deciders, now: config.StartAt,
	}
	for _, seat := range g.table.Seats {
		seat.IsBot = false
	}
	g.table.PreHand = rollOpeningDice(seed, config.HandId, nil)
	if err := g.start.StartExchange(g.table, config.HandId, g.now, emitter{}); err != nil {
		t.Fatal(err)
	}
	for ; g.steps < config.MaxSteps; g.steps++ {
		if err := checkConservation(g.table.Hand); err != nil {
			t.Fatalf("seed %d: %v", seed, err)
		}
		observe(g)
		var err error
		g.now++
		switch g.table.Hand.Phase {
		case constant.HandPhaseExchange:
			err = g.exchange()
		case constant.HandPhaseDingque:
			err = g.dingque()
		case constant.HandPhasePlaying:
			err = g.playing()
		case constant.HandPhaseClaiming:
			err = g.claiming()
		case constant.HandPhaseEnded:
			return
		default:
			t.Fatalf("seed %d: unrecognized phase %v", seed, g.table.Hand.Phase)
		}
		if err != nil {
			t.Fatalf("seed %d step %d: %v", seed, g.steps, err)
		}
	}
	t.Fatalf("seed %d exceeded %d steps", seed, config.MaxSteps)
}

func portraitProjection(t *testing.T, projector *svctable.Projector, g *game, viewer int) portraitCase {
	t.Helper()
	h := g.table.Hand
	total, most := 0, 0
	counts := make(map[entity.Tile]int)
	count := func(tiles []entity.Tile) {
		for _, tile := range tiles {
			counts[tile]++
			total++
			most = max(most, counts[tile])
		}
	}
	tailDraws := 0
	for _, player := range h.Players {
		for _, meld := range player.Melds {
			if meld.Kind != constant.MeldKindPong {
				tailDraws++
			}
		}
	}
	end := len(h.Wall.Tiles) - tailDraws
	count(h.Wall.Tiles[end-h.Wall.Remaining() : end])
	count(h.WinTiles)
	for seat, player := range h.Players {
		if len(player.Melds) > 4 {
			t.Fatalf("seed %d seat %d has %d melds", g.config.Seed, seat, len(player.Melds))
		}
		count(player.Tiles)
		count(h.Discards[seat])
		for _, meld := range player.Melds {
			count(meld.Tiles)
		}
	}
	if total != constant.WallSize || most != constant.CopiesPerTile || len(counts) != 27 {
		t.Fatalf("seed %d step %d: physical tiles=%d distinct=%d max copies=%d", g.config.Seed, g.steps, total, len(counts), most)
	}
	coins := int64(900)
	actions := 0
	for seat, stat := range g.stats {
		if g.fallback[seat] != 0 || stat.Errors != 0 {
			t.Fatalf("seed %d step %d seat %d needed a fallback", g.config.Seed, g.steps, seat)
		}
		actions += stat.Calls
	}
	projected := projector.Project(context.Background(), g.table, int64(viewer+1), 1, int64(g.steps+1),
		g.now, false, g.settle.LastSettlement(h.Id), &coins, nil)
	return portraitCase{
		Source: portraitSource{Seed: g.config.Seed, Actions: actions, Step: g.steps, Kind: "seeded-physical-arena", Policy: "legal-claims-neighbor-discard", PhysicalTiles: total, MaxCopies: most, WinTiles: len(h.WinTiles)},
		View:   converter.ToTableView(projected),
	}
}
