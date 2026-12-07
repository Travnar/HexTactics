using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Ai;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The turn draft against the computer, for one per match: Begin draft on the draft screen locks the map and starts a
/// <see cref="DraftSession"/> for every seat; the human picks on their turns, the computer after a short pause
/// (<see cref="Pacing.DraftPick"/>). When everyone has passed, the match starts with the drafted armies. Leaving the
/// draft screen abandons the draft.
/// </summary>
public partial class GameController
{
    private DraftSession? _turnDraft;

    /// <summary>The offline draft screen takes turns under one per match.</summary>
    private bool OfflineTurnDraft => !_lobbyDraft && _rules.DraftStyle == DraftStyle.OnePerMatch;

    /// <summary>The turn draft running on the draft screen, or null (for match scripts).</summary>
    internal DraftSession? TurnDraft => _turnDraft;

    /// <summary>The screen showing (for match scripts).</summary>
    internal Screen CurrentScreen => _flow.Current;

    /// <summary>The human's seat (for match scripts).</summary>
    internal int LocalSeatIndex => _localSeat.Index;

    /// <summary>The armies of the last match started (for match scripts).</summary>
    internal IReadOnlyDictionary<string, Army>? LastArmies => _armies;

    private void WireTurnDraft()
    {
        var draft = _hud.Start.Draft;
        draft.BeginDraftPressed += BeginTurnDraft;
        draft.TurnPickRequested += id => { if (_onlineTurnDraft) OnlineDraftAct(id); else TurnDraftAct(_localSeat.Index, id); };
        draft.TurnPassRequested += () => { if (_onlineTurnDraft) OnlineDraftAct(null); else TurnDraftAct(_localSeat.Index, null); };
        _flow.Changed += screen =>
        {
            if (screen == Screen.Draft) ShowTurnDraftMode();
            else
            {
                _turnDraft = null; // Back (or the match starting) ends the draft; pending computer picks see it's gone
                _onlineTurnDraft = false; // online, the draft goes on in the lobby: Draft my army opens it again
            }
        };
    }

    /// <summary>On the draft screen: turn mode (before Begin draft, or the draft so far) under one per match, else the usual draft.</summary>
    private void ShowTurnDraftMode()
    {
        if (_onlineTurnDraft && OnlineLobby is { TurnDraft: { } online } lobby)
            _hud.Start.Draft.ShowTurnDraft(online, OnlineLobbySeat, s => OnlineSeatName(lobby, s), s => VisualCatalog.PlayerColor(lobby.ZoneOf(s) ?? s));
        else if (OfflineTurnDraft) _hud.Start.Draft.ShowTurnDraft(_turnDraft, _localSeat.Index, TurnDraftName, VisualCatalog.PlayerColor);
        else _hud.Start.Draft.EndTurnDraft();
    }

    // ---------- online ----------

    /// <summary>The draft screen shows the lobby's turn draft.</summary>
    private bool _onlineTurnDraft;
    /// <summary>The seed of the last online draft opened for this player, so Back keeps it closed until Draft my army.</summary>
    private ulong? _onlineDraftOpened;

    private Tactics.Net.Lobby? OnlineLobby => _hostSession?.Lobby ?? _client?.Lobby?.Lobby;
    private int OnlineLobbySeat => _hostSession is not null ? 0 : _client?.Seat ?? -1;

    private string OnlineSeatName(Tactics.Net.Lobby lobby, int seat) =>
        seat == OnlineLobbySeat ? "You" : lobby.Seats[seat].Name ?? $"Seat {seat + 1}";

    /// <summary>The draft screen in turn mode for the lobby's running draft.</summary>
    private void OpenOnlineTurnDraft(Tactics.Net.Lobby lobby, int seat)
    {
        if (lobby.ZoneOf(seat) is not int zone || zone >= lobby.StartZones || lobby.TurnDraft is not { } d) return;
        _onlineDraftOpened = d.Seed;
        _hud.Start.SetRules(lobby.Rules);
        _hud.Start.Draft.Setup(NetCards, ArmyLoader.FromJson(DataPaths.Read("armies.json")), lobby.ZoneSizes[zone], []);
        _lobbyDraft = true;
        _onlineTurnDraft = true;
        _flow.DraftBackTo = Screen.Lobby;
        _hud.Start.SetLobbyMode(lobby.MapName);
        if (_flow.Current == Screen.Draft) ShowTurnDraftMode();
        else _flow.Show(Screen.Draft);
    }

    /// <summary>
    /// After every lobby update: a newly started turn draft opens the draft screen for everyone; a running one updates it
    /// (and the host has the computer pick for its seats); a finished or cancelled one takes everyone back to the lobby.
    /// </summary>
    private void SyncOnlineTurnDraft()
    {
        if (OnlineLobby is not { } lobby || InOnlineMatch) return;
        int me = OnlineLobbySeat;
        if (lobby.TurnDraft is not { Done: false } d)
        {
            if (_onlineTurnDraft && _flow.Current == Screen.Draft) _flow.Show(Screen.Lobby);
            return;
        }
        if (_onlineTurnDraft && _flow.Current == Screen.Draft) ShowTurnDraftMode();
        else if (_onlineDraftOpened != d.Seed && _flow.Current == Screen.Lobby) OpenOnlineTurnDraft(lobby, me);
        if (d.Turn is not int seat) return;
        if (_hostSession is { } host && lobby.Seats[seat].Kind == Tactics.Net.SeatKind.Computer)
            GetTree().CreateTimer(Pacing.DraftPick, processAlways: false).Timeout += () =>
            {
                if (!ReferenceEquals(host.Lobby.TurnDraft, d) || _hostSession != host) return;
                host.ProposeDraftFor(seat, TurnDraftPicker.Choose(d, seat, (ulong)Random.Shared.NextInt64()));
            };
        else if (seat == me && _dev.Autoplay)
            GetTree().CreateTimer(Pacing.DraftPick, processAlways: false).Timeout += () =>
            {
                if (!ReferenceEquals(OnlineLobby?.TurnDraft, d)) return;
                OnlineDraftAct(TurnDraftPicker.Choose(d, me, (ulong)Random.Shared.NextInt64()));
            };
    }

    /// <summary>This player's pick (or, with a null card, pass) in the lobby's turn draft: the host applies it, a client sends it.</summary>
    private void OnlineDraftAct(string? cardId)
    {
        if (_hostSession is { } host) HostEdit(l => cardId is null ? l.TurnDraftPass(0, NetCards) : l.TurnDraftPick(0, cardId, NetCards));
        else if (_client is { } client)
        {
            if (cardId is null) client.DraftPass();
            else client.DraftPick(cardId);
        }
    }

    private string TurnDraftName(int seat) => seat == _localSeat.Index ? "You" : _slots.Count > 2 ? $"Computer {seat + 1}" : "Computer";

    private void BeginTurnDraft()
    {
        if (!OfflineTurnDraft || _turnDraft is not null) return;
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        var board = _map.Board!;
        var seats = _slots.Select(s => new DraftSeat(s.Id.Index, board.StartZones[s.StartZone].Count)).ToList();
        if (DraftSession.WhyCannotStart(cards, _rules, seats) is { } why)
        {
            _hud.Start.Draft.ShowMapError(why);
            return;
        }
        // The view layer is the only place allowed to pick a random seed.
        _turnDraft = DraftSession.Start(cards, _rules, seats, (ulong)Random.Shared.NextInt64());
        GD.Print($"Turn draft on {_map.Name}: pick order {string.Join(", ", _turnDraft.Order.Select(TurnDraftName))}");
        AfterTurnDraftChange();
    }

    /// <summary>A pick (or, with a null card, a pass) for <paramref name="seat"/>.</summary>
    private void TurnDraftAct(int seat, string? cardId)
    {
        if (_turnDraft is not { } s) return;
        var (next, error) = cardId is null ? s.Pass(seat) : s.Pick(seat, cardId);
        if (error is not null)
        {
            GD.PrintErr($"Turn draft: {error}");
            return;
        }
        string who = seat == _localSeat.Index ? "you" : TurnDraftName(seat);
        GD.Print(cardId is null ? $"Turn draft: {who} stopped drafting" : $"Turn draft: {who} took {s.Cards[cardId].Name}");
        _turnDraft = next;
        AfterTurnDraftChange();
    }

    /// <summary>Shows the draft, then starts the match once it's over, or has the computer pick when it's their turn.</summary>
    private void AfterTurnDraftChange()
    {
        var s = _turnDraft!;
        ShowTurnDraftMode();
        if (s.Done)
        {
            var armies = _slots.ToDictionary(slot => slot.ArmyId, slot =>
            {
                var picks = s.PicksOf(slot.Id.Index);
                var ordered = s.Cards.Keys.Where(picks.Contains).ToList(); // card-list order, the order figures deploy in
                return new Army(slot.ArmyId, slot.Id == _localSeat ? "Your army" : "Computer's army", ordered);
            });
            _humanCards = armies[_slots.First(x => x.Id == _localSeat).ArmyId].CardIds;
            GD.Print("Turn draft over: starting the match.");
            StartGame(armies, Screen.Match, _map);
            return;
        }
        if (s.Turn is int seat && seat != _localSeat.Index)
            GetTree().CreateTimer(Pacing.DraftPick, processAlways: false).Timeout += () =>
            {
                if (!ReferenceEquals(_turnDraft, s)) return; // the draft moved on, or was abandoned
                TurnDraftAct(seat, TurnDraftPicker.Choose(s, seat, (ulong)Random.Shared.NextInt64()));
            };
    }
}
