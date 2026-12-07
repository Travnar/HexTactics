using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Godot;
using Tactics.Ai;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Owns the game state. Every change is asked for through <see cref="Propose"/> and made in <see cref="OnApplied"/>,
/// which hands the resulting events to the <see cref="EventPlayer"/>; offline the one leads straight to the other. AI seats decide on a background thread.
/// Each seat drafts its own army before the match: the human on the draft screen, the computer with <see cref="ArmyDrafter"/>.
/// <see cref="AppFlow"/> decides which screen is up; this class starts, restarts and leaves matches.
/// Command-line dev options are described in <see cref="DevOptions"/>.
/// </summary>
public partial class GameController : Node
{
    private BoardView _board = null!;
    private CameraRig _camera = null!;
    private Node3D _figuresRoot = null!;
    private Hud _hud = null!;
    private EventPlayer _player = null!;
    private MovePreviewController _move = null!;
    private AttackPreviewController _attack = null!;
    private OrderMarkers _markers = null!;
    private AppFlow _flow = null!;
    private readonly Dictionary<int, FigureView> _figures = new();
    private readonly Dictionary<PlayerId, IAgent> _aiSeats = new();

    private MatchNaming _naming = null!;
    private HumanTurnController _turn = null!;
    // The seat this computer's player plays: 0 offline; online, the seat the host gave.
    private PlayerId _localSeat = new(0);
    private bool _aiThinking;
    private bool _preview; // the game behind the title and draft screens: the computer's army stays hidden until Start
    private int _gameId;
    // The sky, sun and table, sized to the board they were built around; rebuilt when a map of another size is picked.
    private Node3D? _world;
    private (Vector3 Center, float Radius) _worldFits;
    // Every map the catalog lists, and the one being played: --map, or Chainridge, or the last one picked on the draft
    // screen. Kept for the session, so Restart, Rematch and Main menu then Play stay on it.
    private IReadOnlyList<MapEntry> _maps = Array.Empty<MapEntry>();
    private MapEntry _map = null!;
    // The map last handed from the builder to the draft screen without saving, listed with the catalog's maps; or null.
    private MapEntry? _unsaved;
    private MapBuilder _builder = null!;
    private bool _mouseInWindow = true;
    // The last match's armies (for Restart and Rematch) and the human's last draft (for Main menu).
    private Dictionary<string, Army>? _armies;
    private IReadOnlyList<string> _humanCards = Array.Empty<string>();
    /// <summary>The rules of matches against the computer: chosen on the Match settings screen (or by --rounds, --points and --draft-style).</summary>
    private MatchRules _rules = MatchRules.Default;

    private DevOptions _dev = new();

    public GameState State { get; private set; } = null!;

    public override void _Process(double delta)
    {
        if (_flow.Current != Screen.MapBuilder) _board.SetHover(_turn.HoveredHex()); // the builder shows its own hover
        // --start-at-frame: press Start with the drafted army, once, after N frames on the title or draft screen.
        if (_dev.StartAtFrame > 0 && _flow.Current is Screen.Title or Screen.Draft && (int)Engine.GetProcessFrames() >= _dev.StartAtFrame)
        {
            GD.Print($"Starting the match from the {_flow.Current} screen at frame {Engine.GetProcessFrames()} (--start-at-frame)");
            _dev = _dev with { StartAtFrame = 0 };
            NewGame(_humanCards, Screen.Match);
        }
    }

    public override void _Ready()
    {
        GetWindow().Title = GameInfo.Title;
        GetWindow().MouseEntered += () => _mouseInWindow = true;
        GetWindow().MouseExited += () => _mouseInWindow = false;
        _dev = DevOptions.Parse(OS.GetCmdlineUserArgs());
        Settings.Load();
        SoundBank.Init(this);
        if (_dev.DumpSfx is { } dumpDir)
        {
            SoundBank.Dump(dumpDir);
            SetProcess(false);
            SetProcessUnhandledInput(false);
            GetTree().Quit();
            return;
        }
        if (_dev.Speed is double speed) Settings.OverrideSpeed((float)speed);
        if (_dev.Players is not null && !_dev.Autoplay)
        {
            GD.PrintErr("--players needs --autoplay; playing with 2.");
            _dev = _dev with { Players = null };
        }
        _maps = MapCatalog.List();
        foreach (var broken in _maps.Where(m => !m.Playable))
            GD.Print($"Map '{broken.Id}' can't be played: {broken.Problem}");
        if (PickStartMap() is not { } startMap)
        {
            GD.PrintErr("No playable map: data/maps has none that loads and passes the map checks.");
            SetProcess(false);
            SetProcessUnhandledInput(false);
            GetTree().Quit(1);
            return;
        }
        _map = startMap;
        _naming = new MatchNaming(() => State, () => _localSeat, _dev.Autoplay) { Online = OnlineSeat };
        BuildWorld();
        _flow = new AppFlow { Name = "AppFlow", Hud = _hud, PauseAtFrame = _dev.PauseAtFrame, RestartAtFrame = _dev.RestartAtFrame };
        AddChild(_flow);
        _flow.Changed += screen =>
        {
            _camera.TitleView = screen == Screen.Title;
            _camera.InputEnabled = screen is not (Screen.Title or Screen.Draft or Screen.Online or Screen.Lobby);
            EndLobbyDraft(screen);
            if (screen != Screen.Match) _board.SetHover(null); // _Process stops while paused, so clear it here
            // An empty board behind the title menu; in the builder the board is the map being built.
            _figuresRoot.Visible = screen is not (Screen.Title or Screen.MapBuilder);
            if (screen == Screen.MapBuilder) _builder.Enter();
        };
        _flow.RestartRequested += RestartMatch;
        _flow.Online = () => InOnlineMatch;
        _flow.LeaveMatchRequested += () =>
        {
            LeaveOnline();
            NewGame(_humanCards, Screen.Title);
        };
        _flow.BackToLobbyRequested += HostBackToLobby;
        _flow.MainMenuRequested += () =>
        {
            LeaveOnline();
            NewGame(_humanCards, Screen.Title);
        };
        _flow.MatchEscape = () => _turn.BackOut() || _hud.Card.CloseIfOpen(); // backing out of aiming wins over the card
        _builder = new MapBuilder
        {
            Name = "MapBuilder", Board = _board, Camera = _camera, Panel = _hud.Builder, MouseInWindow = () => _mouseInWindow,
            BoardReplaced = resetView =>
            {
                DressWorld();
                var keep = _camera.Position;
                _camera.SetHome(_board.BoardCenter, _board.BoardRadius);
                if (resetView) _camera.ResetView();
                else _camera.Position = keep;
            },
        };
        AddChild(_builder);
        _builder.LeaveRequested += () =>
        {
            _builder.Exit();
            NewGame(_humanCards, Screen.Title); // the preview game on the picked map, behind the title again
        };
        _builder.TestPlayRequested += TestPlay;
        _flow.BuilderEscape = _builder.Escape;
        if (_dev.ScreenshotPath is not null) ScreenshotCapture.Attach(this, _dev, _flow, _player);
        _markers = new OrderMarkers(_figures, _hud, () => _localSeat, () => State, Propose);
        _move = new MovePreviewController(_board, _hud, () => _localSeat, () => State, () => _turn.Selected, () => _turn.CanAct(),
            () => _turn.Legal(), id => _turn.ShowSelection(id), Propose, _naming.FigureName, screen => _turn.Pick(screen));
        _attack = new AttackPreviewController(_hud, () => State, () => _turn.Selected, () => _turn.CanAct(), id => _turn.Select(id),
            Propose, _naming.FigureName);
        _turn = new HumanTurnController(_board, _hud, _camera, _markers, _move, _attack, _figures, () => _localSeat, () => State,
            () => !_dev.Autoplay && !_player.Busy && !_aiThinking && _flow.Current == Screen.Match, () => _preview,
            () => !_dev.Autoplay && _mouseInWindow && State is not null && _flow.Current == Screen.Match, GetViewport, Propose);
        _rules = _dev.Rules ?? MatchRules.Default;
        _hud.Start.SetRules(_rules);
        _hud.MatchSetup.Continued += rules =>
        {
            _rules = rules;
            _hud.Start.SetRules(rules);
            _flow.Show(Screen.Draft);
        };
        _hud.Start.StartRequested += ids =>
        {
            if (_lobbyDraft) LobbyArmyChosen(ids);
            else NewGame(ids, Screen.Match);
        };
        WireOnlineScreens();
        WireTurnDraft();
        _hud.Start.Draft.MapPicked += PickMap;
        _markers.DraftChanged = RefreshTable;
        _markers.AllyTag = _naming.PlayerTag;
        _hud.Orders.UnitName = id => Hud.ShortName(State, id);
        _player.Drained += AfterEvents;

        // Show the board behind the title screen, with the first preset army picked to start the draft from.
        // --autoplay and --start skip the title screen.
        var armies = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        // With --open=draft, --start picks the draft's army instead of starting a match.
        if (_dev.StartArmy is { } start && !_dev.Autoplay && _dev.Open is null && StartCards(start, armies) is { } startCards)
        {
            string? failed = NewGame(startCards, Screen.Match);
            if (failed is not null) GD.PrintErr($"--start: {failed}");
            if (_dev.MatchScript is { } matchScript && State is not null)
                MatchScript.Attach(this, matchScript, _turn, _hud, _board, _camera, _markers, () => _localSeat, () => State, Propose,
                    () => !_player.Busy && !_aiThinking);
            return;
        }
        bool online = _dev.Host is not null || _dev.Join is not null;
        var firstArmy = _dev.Open == "draft" && _dev.StartArmy is { } draftArmy && StartCards(draftArmy, armies) is { } listed
            ? listed : armies.Values.First().CardIds;
        NewGame(firstArmy, _dev.Autoplay && !online ? Screen.Match : Screen.Title);
        if (online)
        {
            GoOnlineFromDevOptions();
            return;
        }
        if (_flow.Current == Screen.Title && _dev.Open is { } open)
        {
            if (open == "settings") _flow.OpenOverlay(_hud.SettingsPanel);
            else if (open == "howto") _flow.OpenOverlay(_hud.HowToPlay);
            else if (open == "draft")
            {
                _flow.Show(Screen.Draft);
                if (_dev.DraftQuery is { } query) _hud.Start.Draft.SetQuery(ParseDraftQuery(query));
                // A match script from the draft screen: it can drive a turn draft, then the match that follows.
                if (_dev.MatchScript is { } draftScript)
                    MatchScript.Attach(this, draftScript, _turn, _hud, _board, _camera, _markers, () => _localSeat, () => State, Propose,
                        () => !_player.Busy && !_aiThinking);
            }
            else if (open == "online") _flow.Show(Screen.Online);
            else if (open == "cards") _hud.AddOverlay(CardGallery.Build(CardLoader.FromJson(DataPaths.Read("cards.json"))));
            else if (open == "dice") _hud.AddOverlay(DiceGallery.Build());
            else if (open == "match-setup")
            {
                _hud.MatchSetup.Open(_rules);
                _flow.Show(Screen.MatchSetup);
            }
            else if (open == "builder")
            {
                _flow.Show(Screen.MapBuilder);
                if (_dev.BuilderMap is { } load)
                {
                    if (_maps.FirstOrDefault(m => m.Id == load) is { } entry) _builder.Load(entry);
                    else GD.PrintErr($"--builder-map={load}: no such map in data/maps or {MapCatalog.UserFolder}.");
                }
                if (_dev.BuilderScript is { } script) BuilderScript.Attach(this, script, _builder, _hud, _flow);
            }
            else if (open == "draft-maps")
            {
                // The draft screen with the map list open, to see broken maps greyed out.
                _flow.Show(Screen.Draft);
                // After the panel has laid out, so the list opens under the dropdown.
                GetTree().CreateTimer(Pacing.DevPopupDelay).Timeout += () =>
                {
                    _hud.Start.Draft.MapPicker.ShowPopup();
                    GD.Print($"Map list open: {_hud.Start.Draft.MapPicker.GetPopup().Visible}");
                };
            }
            // --pick-map: choose a map from the draft screen's list, as a player would.
            if (_flow.Current == Screen.Draft && _dev.PickMap is { } pick)
                GetTree().CreateTimer(Pacing.DevPopupDelay).Timeout += () => _hud.Start.Draft.PickMap(pick);
        }
    }

    /// <summary>--draft-query's "text|chips" as a card query (see <see cref="DevOptions.DraftQuery"/>).</summary>
    private static CardQuery ParseDraftQuery(string query)
    {
        var parts = query.Split('|', 2);
        var q = new CardQuery { Text = parts[0] };
        var factions = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var kinds = new HashSet<UnitKind>();
        foreach (var chip in (parts.Length > 1 ? parts[1] : "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (chip == "hero") kinds.Add(UnitKind.Hero);
            else if (chip == "squad") kinds.Add(UnitKind.Squad);
            else if (chip == "ranged") q = q with { Ranged = true };
            else if (chip == "special") q = q with { Special = true };
            else if (chip == "flying") q = q with { Flying = true };
            else if (chip.StartsWith("max=") && int.TryParse(chip[4..], out int max)) q = q with { MaxCost = max };
            else factions.Add(char.ToUpperInvariant(chip[0]) + chip[1..]);
        }
        return q with { Factions = factions, Kinds = kinds };
    }

    /// <summary>--start's cards: a preset army's, or a comma list of card ids; null (after saying why) if it's neither.</summary>
    private static IReadOnlyList<string>? StartCards(string start, IReadOnlyDictionary<string, Army> armies)
    {
        if (armies.TryGetValue(start, out var preset)) return preset.CardIds;
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        var ids = start.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (ids.Length > 0 && ids.All(cards.ContainsKey)) return ids;
        GD.PrintErr($"Unknown --start army '{start}'. Choose one of {string.Join(", ", armies.Keys)}, or list card ids.");
        return null;
    }

    private void BuildWorld()
    {
        _board = new BoardView { Name = "Board" };
        AddChild(_board);
        _figuresRoot = new Node3D { Name = "Figures" };
        AddChild(_figuresRoot);
        _camera = new CameraRig { Name = "CameraRig" };
        AddChild(_camera);
        _hud = new Hud { Name = "Hud" };
        AddChild(_hud);
        _player = new EventPlayer
        {
            Name = "EventPlayer",
            Board = _board,
            RulesBoard = () => State.Board,
            Respawn = SpawnRaised,
            Hud = _hud,
            FigureLookup = id => _figures.TryGetValue(id, out var f) ? f : null,
            AllFigures = () => _figures.Values,
            FigureTop = id => State is not null && State.Figures.TryGetValue(id, out var f) ? _board.FigureSpot(f.Hex, f.Tail) : null,
            RulesFigure = id => State is not null && State.Figures.TryGetValue(id, out var f) ? f : null,
            Effects = _figuresRoot,
            FigureName = _naming.FigureName,
            TurnBannerText = _naming.TurnBannerText,
            PlayerName = _naming.PlayerName,
            Observed = e =>
            {
                _markers.OnEventPlayed(e);
                ShowTurnInPlayback(e);
            },
        };
        AddChild(_player);
    }

    /// <summary>The seats: two (you and the computer), or --players=N with --autoplay. Each is its own team, in its own start zone.</summary>
    private IReadOnlyList<PlayerSlot> _slots = SeatSlots(2);

    private static IReadOnlyList<PlayerSlot> SeatSlots(int seats) =>
        Enumerable.Range(0, seats).Select(i => new PlayerSlot(new PlayerId(i), new TeamId(i), $"draft-{i}", i)).ToList();

    /// <summary>
    /// Starts a game with the human playing <paramref name="humanCards"/> (ignored with --autoplay) and every computer
    /// seat drafting its own army, without seeing anyone else's, then shows <paramref name="screen"/>. On the title and
    /// draft screens the game is only a preview behind the menus: the computer's army stays hidden and nobody acts.
    /// The game is played on <paramref name="mapId"/> if given (it becomes the picked map only if the game starts), or
    /// on the picked map. Returns null once the game is up, or why it couldn't start (the last game is then left as it was).
    /// </summary>
    public string? NewGame(IReadOnlyList<string> humanCards, Screen screen, string? mapId = null)
    {
        RefreshMaps();
        var map = _map;
        if (mapId is not null)
        {
            if (_maps.FirstOrDefault(m => m.Id == mapId) is not { Playable: true } wanted)
                return $"{mapId}.json is no longer in {MapCatalog.UserFolder} or can't be played now.";
            map = wanted;
        }
        var board = map.Board!;
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        int seats = _dev.Players ?? 2;
        if (seats > board.StartZones.Count)
        {
            GD.PrintErr($"--players={seats}: {board.Name} has only {board.StartZones.Count} start zones. Playing with 2.");
            seats = 2;
        }
        _slots = SeatSlots(seats);
        var armies = new Dictionary<string, Army>();
        foreach (var slot in _slots)
        {
            int zoneSize = board.StartZones[slot.StartZone].Count;
            bool drafted = slot.Id != _localSeat || _dev.Autoplay;
            var ids = drafted
                ? ArmyDrafter.Choose(cards, _rules.ArmyPoints, zoneSize, (ulong)Random.Shared.NextInt64(), _rules.DraftStyle)
                : screen == Screen.Match ? humanCards : PreviewArmy(cards, humanCards, zoneSize);
            if (Draft.Validate(cards, ids, _rules.ArmyPoints, zoneSize, _rules.DraftStyle) is { } reason)
            {
                string error = drafted ? $"The computer could not draft an army for seat {slot.Id.Index}: {reason}" : $"Your army is not valid: {reason}";
                GD.PrintErr(error);
                return error;
            }
            string name = slot.Id == _localSeat ? "Your army" : "Computer's army";
            armies[slot.ArmyId] = new Army(slot.ArmyId, name, ids);
        }
        _humanCards = humanCards;
        StartGame(armies, screen, map);
        return null;
    }

    /// <summary>--map (a built-in or saved map id), else Chainridge, else the first playable map; null if none can be played.</summary>
    private MapEntry? PickStartMap()
    {
        var wanted = _maps.FirstOrDefault(m => m.Id == _dev.Map);
        if (wanted is { Playable: true }) return wanted;
        if (wanted is null) GD.PrintErr($"--map={_dev.Map}: no such map in data/maps or {MapCatalog.UserFolder}. Playing {MapCatalog.DefaultId}.");
        else GD.PrintErr($"--map={_dev.Map}: this map can't be played ({wanted.Problem}). Playing {MapCatalog.DefaultId}.");
        return DefaultMap();
    }

    /// <summary>Chainridge, else the first playable map; null if none can be played.</summary>
    private MapEntry? DefaultMap() =>
        _maps.FirstOrDefault(m => m.Id == MapCatalog.DefaultId && m.Playable) ?? _maps.FirstOrDefault(m => m.Playable);

    /// <summary>
    /// Lists the maps again (a map saved or broken since is shown as it is now) and keeps the picked one, freshly loaded.
    /// If the picked map is gone or now broken, Chainridge (or the first playable map) is picked instead, so the dropdown
    /// always shows the map being played. Only if no map can be played at all does the copy loaded earlier stay.
    /// </summary>
    private void RefreshMaps()
    {
        _maps = MapCatalog.List();
        if (_unsaved is not null) _maps = _maps.Append(_unsaved).ToList();
        if (_maps.FirstOrDefault(m => m.Id == _map.Id) is { Playable: true } fresh)
        {
            _map = fresh;
            return;
        }
        var fallback = DefaultMap();
        if (fallback is null)
        {
            GD.PrintErr($"Map '{_map.Id}' can't be played now and no other map can; playing the copy loaded earlier.");
            return;
        }
        GD.PrintErr($"Map '{_map.Id}' is no longer in the catalog or can't be played now; playing {fallback.Name}.");
        _map = fallback;
    }

    /// <summary>
    /// Picked on the draft screen: the preview board, the zone size the draft is checked against, and every later match
    /// switch to that map, once its preview game is up. If it can't start, the previous map stays picked and the draft
    /// panel says why.
    /// </summary>
    private void PickMap(string id)
    {
        if (id == _map.Id) return;
        if (NewGame(_humanCards, Screen.Draft, id) is { } error)
        {
            string name = _maps.FirstOrDefault(m => m.Id == id)?.Name ?? id;
            GD.PrintErr($"Map '{id}' can't be played: {error}");
            _hud.Start.Draft.SetMaps(_maps, _map.Id);
            _hud.Start.Draft.ShowMapError($"Can't play {name}: {error} Still on {_map.Name}.");
            return;
        }
        GD.Print($"Map picked: {_map.Name} ({_map.Id})");
    }

    /// <summary>
    /// Test play from the map builder: the draft screen with the builder's map picked. A saved map with no changes since
    /// is picked from the catalog by <paramref name="savedId"/>; otherwise the board is handed over unsaved, listed on
    /// the draft screen as "&lt;name&gt; (unsaved)" for the rest of the session (until the next test play). If no game can
    /// start on it, the builder stays up and says why.
    /// </summary>
    private void TestPlay(Board board, string? savedId)
    {
        var (previousMap, previousUnsaved) = (_map, _unsaved);
        _unsaved = savedId is null ? new MapEntry(MapCatalog.UnsavedId, $"{board.Name} (unsaved)", false, "", board, null) : null;
        _builder.Exit();
        if (NewGame(_humanCards, Screen.Draft, savedId ?? MapCatalog.UnsavedId) is { } error)
        {
            (_map, _unsaved) = (previousMap, previousUnsaved);
            _builder.Enter();
            _hud.Builder.SetMessage($"Can't test play: {error}", error: true);
            GD.PrintErr($"Test play refused: {error}");
            return;
        }
        GD.Print($"Test play: {_map.Name} ({_map.Id}) picked on the draft screen");
    }

    /// <summary>
    /// The human's figures shown behind the title and draft screens: their army, or, if it doesn't fit this map's
    /// start zone or the settings, its longest legal first part (the draft screen itself shows why the full army can't
    /// start), or an army drafted to fit when no part of it does.
    /// </summary>
    private IReadOnlyList<string> PreviewArmy(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> ids, int zoneSize)
    {
        for (int n = ids.Count; n > 0; n--)
        {
            var part = ids.Take(n).ToList();
            if (Draft.Validate(cards, part, _rules.ArmyPoints, zoneSize, _rules.DraftStyle) is null) return part;
        }
        // Not even its first card fits these settings (a lower budget, say): preview an army drafted to fit, so a map
        // change or test play isn't refused over a preview.
        return ArmyDrafter.Choose(cards, _rules.ArmyPoints, zoneSize, (ulong)Random.Shared.NextInt64(), _rules.DraftStyle);
    }

    /// <summary>Restart match and Rematch: the same armies with a new seed.</summary>
    private void RestartMatch()
    {
        if (_hostSession is { InMatch: true } host)
        {
            if (host.Rematch((ulong)Random.Shared.NextInt64()) is { } why) _hud.SetMessage(why);
            return;
        }
        if (_armies is null || _link is not null) return; // a client waits for the host's rematch
        GD.Print($"Restart match: round {State.Round}, playback {(_player.Busy ? "running" : "idle")}, computer {(_aiThinking ? "thinking" : "idle")}");
        StartGame(_armies, Screen.Match, _map);
    }

    /// <summary>
    /// Leaves whatever was playing and starts a game with <paramref name="armies"/> and a new seed. Playback is dropped
    /// through <see cref="EventPlayer.Reset"/> (which aborts the dice tray and initiative panel), and the new game id
    /// makes any pending computer decision or timer from the old game do nothing. The game is played on
    /// <paramref name="map"/>, which becomes the picked map: the one place a game's board is chosen.
    /// </summary>
    private void StartGame(Dictionary<string, Army> armies, Screen screen, MapEntry map)
    {
        _map = map;
        var board = map.Board!;
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        // The view layer is the only place allowed to pick a random seed.
        ulong seed = (ulong)Random.Shared.NextInt64();
        _armies = armies;
        ShowGame(GameSetup.Create(board, cards, armies, _slots, seed, _rules), armies, screen, seed);
    }

    /// <summary>
    /// Puts <paramref name="state"/> on the table and shows <paramref name="screen"/>: offline a game just set up, online
    /// the match the host started (or, on rejoining, the match so far).
    /// </summary>
    private void ShowGame(GameState state, IReadOnlyDictionary<string, Army> armies, Screen screen, ulong seed)
    {
        var board = state.Board;
        var cards = state.Cards;
        var presets = ArmyLoader.FromJson(DataPaths.Read("armies.json"));
        _player.Reset();
        _player.Interactive = !_dev.Autoplay;
        _player.IsHumanFigure = id => State.Units.Values.Any(u => u.Owner == _localSeat && u.FigureIds.Contains(id));
        _player.IsFlyer = id => State.Figures.TryGetValue(id, out var f) && Abilities.Flies(State.CardOf(f));
        _gameId++;
        State = state;

        // Online every seat gets an agent, used only while the computer on this machine plays it (PlaysHere).
        _aiSeats.Clear();
        foreach (var slot in State.Players)
            if (slot.Id != _localSeat || _dev.Autoplay || _link is not null)
                _aiSeats[slot.Id] = new GreedyAgent(seed + (ulong)slot.Id.Index + 1);
        _awaitingHost = false;

        _turn.ClearSelection();
        _attack.Close();
        _markers.Draft = null;
        _markers.ClearAllies();
        _hud.Pause.SetOnline(_link is not null, _hostSession is not null);
        _hud.Orders.Close();
        _move.ClearMovePreview();
        _aiThinking = false;
        _board.Build(board);
        DressWorld();
        _camera.SetHome(_board.BoardCenter, _board.BoardRadius);
        // A new match (Start, Restart, Rematch) starts from the default view; behind the menus, the view of this board.
        _camera.ResetView();
        _preview = screen is Screen.Title or Screen.Draft or Screen.Online or Screen.Lobby;
        SpawnFigures();
        if (screen == Screen.Match && _dev.CameraFocus is int focus && _figures.TryGetValue(focus, out var focused))
            _camera.Focus(focused.Position, _dev.CameraFocusDistance);
        if (screen == Screen.Match && _dev.CameraFocusHex is var (col, row))
            _camera.Focus(_board.TopCenter(Hex.FromOffsetOddR(col, row)), _dev.CameraFocusDistance);
        _hud.ClearLog();
        _hud.SetMessage("");
        _hud.Card.Visible = false;
        // Keeps the human's last picks, so the draft screen reopens with them.
        _hud.Start.Draft.Setup(cards, presets, board.StartZones[State.Slot(_localSeat).StartZone].Count, _humanCards);
        _hud.Start.Draft.SetMaps(_maps, _map.Id);
        _flow.Show(screen);
        if (_preview)
        {
            RefreshPanels();
            return;
        }
        _hud.Log($"New game on {board.Name}.");
        GD.Print($"New game on {board.Name}.");
        foreach (var slot in State.Players)
        {
            if (slot.Id == _localSeat && !_dev.Autoplay) continue;
            string who = _dev.Autoplay || _link is not null ? $"{_naming.PlayerName(slot.Id)}'s army" : "Computer's army";
            string line = $"{who}: {string.Join(", ", armies[slot.ArmyId].CardIds.Select(id => cards[id].Name))}";
            _hud.Log(line);
            GD.Print(line);
        }
        AfterEvents();
    }

    /// <summary>
    /// The sky, sun and table around the board just built: made once, and made again only when a board of another
    /// center or size is up. The old set leaves the tree before the new one enters, so only one environment ever exists.
    /// </summary>
    private void DressWorld()
    {
        var fits = (_board.BoardCenter, _board.BoardRadius);
        if (_world is not null && _worldFits == fits) return;
        if (_world is not null)
        {
            RemoveChild(_world);
            _world.QueueFree();
        }
        _world = new Node3D { Name = "World" };
        AddChild(_world);
        WorldDressing.Build(_world, fits.BoardCenter, fits.BoardRadius);
        _worldFits = fits;
    }

    /// <summary>A raised figure gets a fresh view where it stands (its old one was toppled and hidden); built from the event,
    /// since the settled state may already have lost it again.</summary>
    private FigureView? SpawnRaised(FigureRaised r)
    {
        if (_figures.Remove(r.FigureId, out var old)) old.QueueFree();
        var unit = State.Units[r.UnitId];
        var view = FigureView.Create(new Figure(r.FigureId, r.UnitId, r.At, 0), State.Cards[unit.CardId], unit.Owner.Index);
        view.Position = _board.TopCenter(r.At);
        int facing = State.Figures.TryGetValue(r.FigureId, out var settled) ? settled.Facing
            : State.Figures.TryGetValue(r.RaiserId, out var raiser) ? Facings.Toward(raiser.Hex, r.At) : 0;
        view.SetFacing(BoardView.DirectionVector(facing));
        _figuresRoot.AddChild(view);
        _figures[r.FigureId] = view;
        return view;
    }

    private void SpawnFigures()
    {
        foreach (var child in _figuresRoot.GetChildren()) child.QueueFree();
        _figures.Clear();
        foreach (var f in State.Figures.Values.OrderBy(f => f.Id))
        {
            // While drafting, the human must not see (and counter) the computer's army.
            if (_preview && State.OwnerOf(f) != _localSeat) continue;
            var view = FigureView.Create(f, State.CardOf(f), State.OwnerOf(f).Index);
            view.Position = _board.FigureSpot(f.Hex, f.Tail);
            if (f.Tail is { } tail) view.Align(_board.TopCenter(f.Hex), _board.TopCenter(tail));
            else view.SetFacing(BoardView.DirectionVector(f.Facing));
            _figuresRoot.AddChild(view);
            _figures[f.Id] = view;
        }
    }

    /// <summary>The ring, turn strip and status line move with the turn banners, ahead of the settled state.</summary>
    private void ShowTurnInPlayback(GameEvent e)
    {
        switch (e)
        {
            case InitiativeRolled i:
                _hud.Turns.Build(i.TurnOrder, _naming.PlayerTag);
                _hud.Table.ShowInitiative(i.TurnOrder, State);
                break;
            case TurnStarted t:
                ShowActiveRings(t.UnitId);
                _hud.Turns.ShowTurn(t.Player, t.OrderIndex);
                _hud.Table.ShowTurn(t.Player, t.OrderIndex, t.UnitId, playing: true);
                _hud.ShowTurnStatus(State.Round, $"{_naming.WhoseTurn(t.Player)}: Order {Hud.Numeral(t.OrderIndex)}, {_naming.CardName(t.UnitId)}");
                break;
            case TurnSkipped t:
                _hud.Turns.ShowTurn(t.Player, t.OrderIndex);
                _hud.Table.ShowTurn(t.Player, t.OrderIndex, t.UnitId, playing: false);
                break;
        }
    }

    /// <summary>
    /// The status line, turn strip and the cards on the table, from the settled state (never mid-playback, so life drops only once the
    /// dice have shown it). Behind the title and draft screens the table stays empty: the computer's army is a secret.
    /// </summary>
    private void RefreshPanels()
    {
        _hud.UpdateStatus(State, _naming.WhoseTurn, _naming.CardName);
        _hud.Turns.Refresh(State, _naming.PlayerTag);
        if (_preview) _hud.Table.Clear();
        else
        {
            RefreshTable();
            _markers.RefreshAllies();
        }
    }

    private void RefreshTable()
    {
        var draft = _markers.Draft is { } d && State.Phase == Phase.AssignOrders
            ? Enumerable.Range(0, d.Slots).Select(k => d[k]?.UnitId).ToList()
            : null;
        _hud.Table.OrdersOpen = _markers.OrderTrayOpen;
        _hud.Table.Refresh(State, _localSeat, _naming.PlayerName, draft);
        _hud.Card.Refresh(State);
    }

    // ---------- the one way state changes ----------

    /// <summary>A command from the player's UI or a computer seat. Offline it is applied at once.</summary>
    public void Propose(Command command)
    {
        if (_link is not null)
        {
            if (_awaitingHost) return; // one proposal at a time: the host answers each
            _awaitingHost = true;
            _link.Propose(command);
            return;
        }
        var result = GameRules.Apply(State, command);
        if (!result.Ok)
        {
            OnRejected(command.ToString(), result.Error ?? "Not allowed.");
            return;
        }
        OnApplied(command, result);
    }

    /// <summary>A command that was applied: the new state, and its events to play.</summary>
    private void OnApplied(Command command, ApplyResult result)
    {
        // Read before taking the new state: once the activation ends, State.Current is the next unit.
        string? endingUnit = command is EndActivation && PlaysHere(command.Player) && State.Current is not null
            ? _naming.UnitName(State.Current.UnitId)
            : null;
        _attack.Close();
        _move.ClearMovePreview();
        _hud.SetMessage("");
        State = result.State;
        _turn.ClearSelection();
        if (endingUnit is not null && _player.Interactive) _player.EnqueueBanner($"{endingUnit}'s turn is over");
        _player.Enqueue(result.Events);
    }

    private void OnRejected(string what, string reason)
    {
        GD.PrintErr($"Rejected {what}: {reason}");
        _attack.Close();
        _move.ClearMovePreview();
        _turn.ClearSelection();
        AfterEvents();
        // After AfterEvents, so the turn prompt doesn't replace the reason.
        _hud.SetMessage(reason);
    }

    /// <summary>
    /// Whether the computer on this machine plays <paramref name="seat"/>: offline the computer seats; online the host
    /// plays the computer seats and those of players who dropped out, and --autoplay plays the local seat.
    /// </summary>
    private bool PlaysHere(PlayerId seat) => _link is null
        ? _aiSeats.ContainsKey(seat)
        : (_dev.Autoplay && seat == _localSeat && !LocalSeatAway) || (_hostSession?.ComputerSeats.Contains(seat.Index) ?? false);

    /// <summary>Called when all events have played: decide who acts next.</summary>
    private void AfterEvents()
    {
        RefreshPanels();
        _hud.EndButton.Disabled = !_turn.CanAct();
        ShowActiveRings(!_preview && State.Phase == Phase.Turns ? State.Current?.UnitId : null);
        if (_preview) return;

        switch (State.Phase)
        {
            case Phase.GameOver:
                ShowGameOver();
                return;
            case Phase.AssignOrders:
            {
                var waiting = State.Players.Select(p => p.Id).Where(p => !State.IsEliminated(p) && !State.Orders.ContainsKey(p)).ToList();
                var ai = waiting.FirstOrDefault(PlaysHere, new PlayerId(-1));
                if (ai.Index >= 0) { RunAi(ai); return; }
                if (waiting.Contains(_localSeat) && !_hud.Orders.Visible) _markers.OpenOrderTray();
                return;
            }
            case Phase.Turns when PlaysHere(State.ActivePlayer):
                RunAi(State.ActivePlayer);
                return;
            case Phase.Turns when State.ActivePlayer == _localSeat:
                _turn.ShowActiveUnit();
                return;
            case Phase.Turns:
                // Online, another player is taking their turn: nothing to click here.
                _board.ClearHighlights();
                _hud.Card.SetSpecials(Array.Empty<(string, string)>());
                _hud.SetMessage($"Waiting for {_naming.PlayerName(State.ActivePlayer)}.");
                return;
        }
    }

    private void RunAi(PlayerId seat)
    {
        if (_aiThinking || (_awaitingHost && seat == _localSeat)) return;
        _aiThinking = true;
        var view = PlayerView.For(State, seat);
        var agent = _aiSeats[seat];
        int game = _gameId;
        // Submit once both the decision and the minimum think time are done, whichever finishes second.
        Command? decision = null;
        bool minTimeDone = false;
        void SubmitWhenReady()
        {
            if (game != _gameId) return; // a new game started meanwhile
            if (decision is null || !minTimeDone) return;
            // A decision can arrive while the game is paused: hold it until play resumes.
            if (GetTree().Paused) { GetTree().CreateTimer(0, processAlways: false).Timeout += SubmitWhenReady; return; }
            _aiThinking = false;
            if (_hostSession is not null && seat != _localSeat)
            {
                if (_hostSession.ProposeFor(seat, decision) is { } refused) OnRejected(decision.ToString(), refused);
            }
            else Propose(decision);
        }
        GetTree().CreateTimer(Pacing.AiMinThink, processAlways: false).Timeout += () => { minTimeDone = true; SubmitWhenReady(); };
        Task.Run(() => DecideWithoutCollections(agent, view, seat)).ContinueWith(t =>
        {
            Callable.From(() =>
            {
                if (game != _gameId) return;
                if (t.IsFaulted) { _aiThinking = false; GD.PrintErr(t.Exception); return; }
                decision = t.Result;
                SubmitWhenReady();
            }).CallDeferred();
        });
    }

    /// <summary>
    /// Runs the computer's decision with the garbage collector held off. A collection that a worker thread's
    /// allocations start while Godot's main thread is in engine code can crash the engine (an access violation inside
    /// one of its locks, first seen in the opening frames of a match). A no-GC region starts with one blocking
    /// collection, which is safe, and allows none until the decision is made. See docs/sprints/2026-12-04-sprint.md.
    /// </summary>
    private static Command DecideWithoutCollections(IAgent agent, GameState view, PlayerId seat)
    {
        bool held = false;
        try { held = GC.TryStartNoGCRegion(NoCollectionBudget); }
        catch (InvalidOperationException) { } // already in one; decide anyway
        try { return agent.Decide(view, seat); }
        finally
        {
            // The region ends by itself if the decision allocates past the budget.
            if (held && System.Runtime.GCSettings.LatencyMode == System.Runtime.GCLatencyMode.NoGCRegion) GC.EndNoGCRegion();
        }
    }

    // Far above what one decision allocates; it is only reserved, not committed up front.
    private const long NoCollectionBudget = 200L * 1024 * 1024;

    private void ShowGameOver()
    {
        if (_flow.Current == Screen.Result) return;
        string title = _naming.ResultTitle();
        if (!State.IsDraw) SoundBank.Play(title == "Defeat" ? Sfx.Defeat : Sfx.Victory);
        int round = Math.Min(State.Round, State.Rules.Rounds);
        _hud.SetMessage("");
        _hud.GameOver.SetResult(title, _naming.ResultDetail(round));
        _hud.GameOver.SetOnline(_link is not null, _hostSession is not null);
        _flow.Show(Screen.Result);
        GD.Print($"Game over: {title} after round {round}");
        if (_dev.Autoplay && _dev.ScreenshotPath is null && !_dev.NetBackToLobby) GetTree().Quit();
    }

    /// <summary>Rings the figures of the unit taking its turn (any player's), or none.</summary>
    private void ShowActiveRings(string? unitId)
    {
        var ids = unitId is not null && State.Units.TryGetValue(unitId, out var unit) ? unit.FigureIds : System.Collections.Immutable.ImmutableArray<int>.Empty;
        foreach (var (id, view) in _figures) view.SetActive(ids.Contains(id));
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (_flow.Current == Screen.MapBuilder) return; // the builder takes the board's clicks (MapBuilder._UnhandledInput)
        _turn.OnUnhandledInput(e);
    }
}
