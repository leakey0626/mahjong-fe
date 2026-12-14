// Overlay this file onto src/service/hand/frontend_ordered_replay_test.go in
// the backend checkout, then run TestExportFrontendOrderedWall.
package hand_test

import (
	"context"
	"encoding/json"
	"os"
	"strconv"
	"testing"

	"mahjong/src/constant"
	"mahjong/src/converter"
	"mahjong/src/domain/entity"
	"mahjong/src/domain/rule"
	"mahjong/src/domain/value"
	"mahjong/src/protocol/httpapi"
	"mahjong/src/service/hand"
	"mahjong/src/service/table"
)

type orderedWallSource struct {
	Kind          string `json:"kind"`
	Scenario      string `json:"scenario"`
	Actions       int    `json:"actions"`
	PhysicalTiles int    `json:"physicalTiles"`
	MaxCopies     int    `json:"maxCopies"`
	WinTiles      int    `json:"winTiles"`
}

type orderedWallSnapshot struct {
	Name   string                `json:"name"`
	Stage  string                `json:"stage"`
	Source orderedWallSource     `json:"source"`
	View   *httpapi.TableViewDTO `json:"view"`
}

func TestExportFrontendOrderedWall(t *testing.T) {
	output := os.Getenv("MAHJONG_ORDERED_REPLAY_OUTPUT")
	if output == "" {
		t.Skip("set MAHJONG_ORDERED_REPLAY_OUTPUT to export snapshots")
	}
	hands := specHands(t, multiDealerHand, multiWinHandA, multiWinHandB, tongHandA)
	f := startOrderedPhysicalHand(t, hands, tile(constant.SuitTiao, 2))
	now := testNow
	actions := 1 + 2*constant.SeatCount // Deal, four exchanges and four dingque choices.
	execute := func(action func(now int64) hand.Error) {
		now++
		requireNoError(t, action(now))
		actions++
		assertConservation(t, f.table)
	}

	projector := table.NewProjector(func(_ context.Context, ids []int64) (map[int64]*entity.User, value.Error) {
		names := []string{"小雷", "阿哲", "阿青", "小北"}
		users := make(map[int64]*entity.User, len(ids))
		for _, id := range ids {
			seat := int(id - 100)
			users[id] = &entity.User{Id: id, Nickname: names[seat], Avatar: strconv.Itoa(seat)}
		}
		return users, nil
	}, nil)
	var snapshots []orderedWallSnapshot
	capture := func(name, stage string, viewer int) {
		current := f.table.Hand
		tileCount, maxCopies := countOrderedWallTiles(current)
		if tileCount != constant.WallSize || maxCopies != constant.CopiesPerTile {
			t.Fatalf("%s: physical inventory count=%d maxCopies=%d", name, tileCount, maxCopies)
		}
		coins := int64(900)
		view := projector.Project(context.Background(), f.table, int64(100+viewer), 1, int64(actions), now, false,
			f.settle.LastSettlement(current.Id), &coins, nil)
		snapshots = append(snapshots, orderedWallSnapshot{
			Name: name, Stage: stage, View: converter.ToTableView(view),
			Source: orderedWallSource{Kind: "ordered-wall", Scenario: "first-discard-double-hu",
				Actions: actions, PhysicalTiles: tileCount, MaxCopies: maxCopies, WinTiles: len(current.WinTiles)},
		})
	}

	winningTile := tile(constant.SuitTiao, 5)
	execute(func(now int64) hand.Error { return f.actions.Discard(f.table, 0, winningTile, false, now, f.rec) })
	window := f.table.Hand.ClaimWindow
	requireSeats(t, window.Eligible, 1, 2)
	execute(func(now int64) hand.Error {
		return f.actions.Claim(f.table, 1, window.Id, constant.ClaimKindHu, winningTile, now, f.rec)
	})
	requireClaimOption(t, f.table.Hand.ClaimWindow.Options[2], constant.ClaimKindHu, winningTile)
	capture("engine-ordered-double-hu-pending", "一炮两响·另一家待响应", 2)

	execute(func(now int64) hand.Error {
		return f.actions.Claim(f.table, 2, window.Id, constant.ClaimKindHu, winningTile, now, f.rec)
	})
	if f.table.Hand.WonCount() != 2 || len(f.table.Hand.WinTiles) != 1 {
		t.Fatal("expected two winners sharing a single physical discard")
	}

	for !f.table.Hand.Wall.Empty() || f.table.Hand.Phase == constant.HandPhaseClaiming {
		advanceOrderedWall(t, f, execute)
	}
	if current := f.table.Hand; current.Phase != constant.HandPhasePlaying ||
		len(current.Discards[0]) < 24 || len(current.Discards[3]) < 24 {
		t.Fatalf("expected the remaining seats to play through two long rivers: phase=%d rivers=%d/%d",
			current.Phase, len(current.Discards[0]), len(current.Discards[3]))
	}
	capture("engine-ordered-early-double-hu-wall-empty", "自己和上家先胡·余两家打到牌墙空", 2)

	advanceOrderedWall(t, f, execute)
	if current := f.table.Hand; current.Phase != constant.HandPhaseEnded || current.EndReason != constant.HandEndReasonWallEmpty {
		t.Fatal("final discard should settle the exhausted wall")
	}
	capture("engine-ordered-double-hu-settlement", "一炮两响·共享胡牌张的结算亮牌", 2)

	data, err := json.Marshal(snapshots)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, append(data, '\n'), 0644); err != nil {
		t.Fatal(err)
	}
}

// Reverse a legal exchange to arrange the desired post-exchange hands. The
// backend still performs the wall cut, deal, three-tile exchange and dingque.
func startOrderedPhysicalHand(t *testing.T, afterExchange [constant.SeatCount][]entity.Tile, dealerDraw entity.Tile) *fixture {
	t.Helper()
	var received, dealt [constant.SeatCount][]entity.Tile
	for seat, tiles := range afterExchange {
		received[seat] = entity.SmallestSuitExchange(tiles)
		if len(received[seat]) != constant.ExchangeTileCount {
			t.Fatalf("seat %d has no same-suit exchange", seat)
		}
	}
	for seat, tiles := range afterExchange {
		mine := append([]entity.Tile(nil), tiles...)
		for _, tile := range received[seat] {
			mine = removeTiles(t, mine, tile, 1)
		}
		dealt[seat] = append(mine, received[constant.ExchangeOpposite.Recipient(seat)]...)
	}
	wall := riggedWall(t, dealt, dealerDraw)
	// Dealer 0 and exchange dice 3+4 opens after 60 tiles. Undo that rotation.
	if !wall.Cut(constant.WallSize - 60) {
		t.Fatal("could not arrange wall before the dice cut")
	}
	f := newFixtureWithRules(t, rule.NewSichuan(), func() (*entity.Wall, hand.Error) { return wall, nil })
	f.table.PreHand = &entity.PreHand{
		HandId: "ordered-shared-discard", Stage: constant.PreHandDiceComplete, DealerSeat: 0,
		ExchangeDirection: constant.ExchangeOpposite,
		Rolls: []entity.DiceRoll{
			{SeatIndex: 0, Stage: constant.PreHandElectDealer, Round: 1, Dice: [2]int{6, 6}},
			{SeatIndex: 1, Stage: constant.PreHandElectDealer, Round: 1, Dice: [2]int{4, 5}},
			{SeatIndex: 2, Stage: constant.PreHandElectDealer, Round: 1, Dice: [2]int{4, 5}},
			{SeatIndex: 3, Stage: constant.PreHandElectDealer, Round: 1, Dice: [2]int{4, 5}},
			{SeatIndex: 0, Stage: constant.PreHandRollExchange, Dice: [2]int{3, 4}},
		},
	}
	requireNoError(t, f.start.StartExchange(f.table, f.table.PreHand.HandId, testNow, f.rec))
	for seat := range received {
		requireNoError(t, f.start.Exchange(f.table, seat, received[constant.ExchangeOpposite.Recipient(seat)], false, testNow, f.rec))
	}
	f.dingqueAll(t, testNow, constant.SuitTong)
	assertConservation(t, f.table)
	return f
}

func advanceOrderedWall(t *testing.T, f *fixture, execute func(func(int64) hand.Error)) {
	t.Helper()
	current := f.table.Hand
	if current.Phase == constant.HandPhaseClaiming {
		window := current.ClaimWindow
		for _, seat := range window.Eligible {
			if _, responded := window.Responses[seat]; !responded {
				execute(func(now int64) hand.Error { return f.actions.Pass(f.table, seat, window.Id, now, f.rec) })
			}
		}
		return
	}
	if current.Phase != constant.HandPhasePlaying || current.ActingSeat < 0 {
		t.Fatalf("cannot advance phase %d", current.Phase)
	}
	execute(func(now int64) hand.Error { return f.actions.AutoDiscard(f.table, current.ActingSeat, now, f.rec) })
}

func countOrderedWallTiles(current *entity.Hand) (int, int) {
	counts := make(map[entity.Tile]int)
	add := func(tiles []entity.Tile) {
		for _, tile := range tiles {
			counts[tile]++
		}
	}
	wall := *current.Wall
	for face, ok := wall.Draw(); ok; face, ok = wall.Draw() {
		counts[face]++
	}
	for seat, player := range current.Players {
		add(player.Tiles)
		for _, meld := range player.Melds {
			add(meld.Tiles)
		}
		add(current.Discards[seat])
	}
	add(current.WinTiles)
	var total, maximum int
	for _, count := range counts {
		total += count
		maximum = max(maximum, count)
	}
	return total, maximum
}
