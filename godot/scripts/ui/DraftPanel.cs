using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Builds the human's army by browsing unit cards. A bar on top searches and filters the cards (<see cref="CardSearch"/>),
/// which lie in one row that scrolls left and right; clicking a card adds it (a unique card already taken is taken back
/// out; a common card adds another copy). Your army lies along the bottom as smaller cards with a ✕ each, beside the
/// point total, figure count, the reason the army isn't legal yet, the preset armies, Clear and <b>Start</b>. Start is
/// enabled only for a legal army and raises <see cref="StartRequested"/> with the chosen card ids in card-list order, the
/// order figures deploy in. The rules (<see cref="Draft"/>) decide legality. Under the bar, a dropdown picks the map
/// (<see cref="SetMaps"/>); maps that can't be played are greyed out, and each one's file and reason is listed under it.
/// Picking one raises <see cref="MapPicked"/>, and GameController calls <see cref="Setup"/> again with that map's start
/// zone size.
/// </summary>
public partial class DraftPanel : VBoxContainer
{
    public event Action<IReadOnlyList<string>>? StartRequested;
    /// <summary>Raised with a map id when the player picks a playable map other than the current one.</summary>
    public event Action<string>? MapPicked;
    /// <summary>Turn mode: Begin draft was pressed (the map is settled and the turn draft can start).</summary>
    public event Action? BeginDraftPressed;
    /// <summary>Turn mode: the player picks this card on their turn.</summary>
    public event Action<string>? TurnPickRequested;
    /// <summary>Turn mode: Done drafting, confirmed if points were left.</summary>
    public event Action? TurnPassRequested;

    // Turn mode (one per match): the session shown (null before Begin draft), this player's seat, and how seats are named and coloured.
    private bool _turnMode;
    private DraftSession? _session;
    private int _mySeat;
    private Func<int, string> _seatName = i => $"Seat {i + 1}";
    private Func<int, Color> _seatColor = _ => Colors.White;
    private HBoxContainer _turnStrip = null!;
    private Label _turnLine = null!;
    private ConfirmationDialog _passConfirm = null!;

    /// <summary>The cost limits the "Up to" chip cycles through; null is no limit.</summary>
    private static readonly int?[] CostSteps = [null, 60, 80, 100, 150];
    private const int CardGap = 14;
    /// <summary>The draft row's cards are as wide as its height allows, within these limits.</summary>
    private const float MinCardWidth = 130, ArmyCardWidth = 104;
    private float _cardWidth = CardView.FullWidth;

    private IReadOnlyDictionary<string, UnitCard> _cards = new Dictionary<string, UnitCard>();
    private int _zoneSize;
    private MatchRules _rules = MatchRules.Default;

    /// <summary>The match's army points and draft style, which the totals line and every check use.</summary>
    public void SetRules(MatchRules rules)
    {
        _rules = rules;
        if (_cards.Count > 0) RefreshCards();
    }
    // How many of each card are picked: a unique card 0 or 1, a common card any number.
    private readonly Dictionary<string, int> _picked = new();
    private readonly Dictionary<string, CardView> _shown = new();

    // The query, and the bar's controls that show it.
    private string _text = "";
    private readonly HashSet<string> _factions = new();
    private readonly HashSet<UnitKind> _kinds = new();
    private bool _ranged, _special, _flying;
    private int _costStep;
    private CardSort _sort = CardSort.Cost;
    private LineEdit _search = null!;
    private HBoxContainer _factionChips = null!;
    private Button _all = null!, _heroes = null!, _squads = null!, _rangedChip = null!, _specialChip = null!, _flyingChip = null!, _cost = null!;
    private OptionButton _sortPicker = null!;
    private Label _count = null!;

    private ScrollContainer _rowScroll = null!;
    private HBoxContainer _row = null!;
    private VBoxContainer _empty = null!;
    private HBoxContainer _hand = null!;
    private HBoxContainer _presets = null!;
    private Label _totals = null!;
    private Label _reason = null!;
    private Button _start = null!;
    private OptionButton _maps = null!;
    private Label _mapHint = null!;
    private HBoxContainer _mapRow = null!;
    private bool _lobbyMode;
    private VBoxContainer _brokenList = null!;
    private Label _mapError = null!;
    /// <summary>The most broken maps listed by name under the map row; the rest are counted in a "+N more" line.</summary>
    private const int MaxBrokenLines = 4;
    private static readonly Color HintColor = new(0.75f, 0.75f, 0.78f);
    private static readonly Color ProblemColor = UiTheme.Problem;
    private readonly List<string> _mapIds = new();

    /// <summary>The map dropdown (for the --open=draft-maps screenshot option).</summary>
    public OptionButton MapPicker => _maps;

    public override void _Ready()
    {
        AddThemeConstantOverride("separation", 8);
        SizeFlagsVertical = SizeFlags.ExpandFill;
        var bar = Bar();
        AddChild(bar);

        // The map picker sits at the end of the bar, so it shares the bar's second line on a narrow screen.
        var mapRow = _mapRow = new HBoxContainer();
        mapRow.AddThemeConstantOverride("separation", 12);
        var mapLabel = Ui.Label("Map:", 15);
        mapLabel.AutowrapMode = TextServer.AutowrapMode.Off;
        mapLabel.VerticalAlignment = VerticalAlignment.Center;
        mapRow.AddChild(mapLabel);
        _maps = new OptionButton { CustomMinimumSize = new Vector2(280, 0), FitToLongestItem = true };
        _maps.AddThemeFontSizeOverride("font_size", 15);
        _maps.GetPopup().AddThemeFontSizeOverride("font_size", 15);
        _maps.ItemSelected += index =>
        {
            if (index < 0 || index >= _mapIds.Count || _maps.IsItemDisabled((int)index)) return;
            // Deferred: the handler rebuilds this dropdown, which shouldn't happen inside its own signal.
            string id = _mapIds[(int)index];
            Callable.From(() => MapPicked?.Invoke(id)).CallDeferred();
        };
        mapRow.AddChild(_maps);
        _mapHint = Ui.Label("", 13);
        _mapHint.AutowrapMode = TextServer.AutowrapMode.Off;
        _mapHint.VerticalAlignment = VerticalAlignment.Center;
        _mapHint.AddThemeColorOverride("font_color", HintColor);
        mapRow.AddChild(_mapHint);
        bar.AddChild(mapRow);
        _brokenList = new VBoxContainer { Visible = false };
        _brokenList.AddThemeConstantOverride("separation", 0);
        AddChild(_brokenList);
        _mapError = Ui.Label("", 14);
        _mapError.AddThemeColorOverride("font_color", ProblemColor);
        _mapError.Visible = false;
        AddChild(_mapError);

        _turnStrip = new HBoxContainer { Visible = false };
        _turnStrip.AddThemeConstantOverride("separation", 10);
        AddChild(_turnStrip);
        _turnLine = Ui.Label("", 16);
        _turnLine.Visible = false;
        AddChild(_turnLine);

        AddChild(CardRow());
        AddChild(ArmyBand());

        _passConfirm = new ConfirmationDialog { Title = "Done drafting", OkButtonText = "Done drafting", CancelButtonText = "Keep picking" };
        _passConfirm.Confirmed += () => TurnPassRequested?.Invoke();
        AddChild(_passConfirm);
    }

    /// <summary>
    /// Turn mode, for one per match: <paramref name="session"/> null shows the map list and Begin draft (cards can't be
    /// added yet); otherwise the pick order, whose pick it is, the cards others took (greyed, with their name), and this
    /// player's picks as their army, which can't be taken back. Adding works only on your pick; Done drafting passes.
    /// </summary>
    public void ShowTurnDraft(DraftSession? session, int mySeat, Func<int, string> seatName, Func<int, Color> seatColor)
    {
        _turnMode = true;
        _session = session;
        _mySeat = mySeat;
        _seatName = seatName;
        _seatColor = seatColor;
        _picked.Clear();
        if (session is not null) foreach (var id in session.PicksOf(mySeat)) _picked[id] = 1;
        _maps.Disabled = session is not null;
        _presets.Visible = false;
        RefreshTurnStrip();
        RefreshArmy();
    }

    /// <summary>Back to drafting on your own (any other draft style).</summary>
    public void EndTurnDraft()
    {
        if (!_turnMode) return;
        _turnMode = false;
        _session = null;
        _picked.Clear();
        _maps.Disabled = false;
        _presets.Visible = true;
        _turnStrip.Visible = _turnLine.Visible = false;
        RefreshArmy();
    }

    public bool TurnMode => _turnMode;

    /// <summary>Presses Begin draft or Done drafting as a player would (for match scripts); the pass is confirmed.</summary>
    public void PressTurnButton(bool confirm)
    {
        _start.EmitSignal(BaseButton.SignalName.Pressed);
        if (confirm && _passConfirm.Visible)
        {
            _passConfirm.Hide();
            TurnPassRequested?.Invoke();
        }
    }

    /// <summary>Whether the card <paramref name="id"/> shows another player's "Taken by" tag (for match scripts).</summary>
    public bool ShowsTakenBy(string id) => _shown.TryGetValue(id, out var view) && view.TakenBy is not null;

    /// <summary>Clicks the card <paramref name="id"/> as a player would (for match scripts).</summary>
    public void ClickCard(string id)
    {
        if (_cards.TryGetValue(id, out var card)) OnCardClicked(card);
    }

    private void RefreshTurnStrip()
    {
        foreach (var child in _turnStrip.GetChildren()) { _turnStrip.RemoveChild(child); child.QueueFree(); }
        _turnStrip.Visible = _turnLine.Visible = _session is not null;
        if (_session is not { } s) return;
        var caption = Ui.Label("Pick order:", 15);
        caption.AutowrapMode = TextServer.AutowrapMode.Off;
        _turnStrip.AddChild(caption);
        foreach (int seat in s.Order)
        {
            bool now = s.Turn == seat;
            string text = _seatName(seat) + (s.HasPassed(seat) ? " (done)" : "");
            var l = Ui.Label(now ? $"▶ {text}" : text, now ? 17 : 15);
            l.AutowrapMode = TextServer.AutowrapMode.Off;
            l.AddThemeColorOverride("font_color", _seatColor(seat));
            if (!now) l.Modulate = new Color(1, 1, 1, s.HasPassed(seat) ? 0.4f : 0.75f);
            _turnStrip.AddChild(l);
        }
        _turnLine.Text = s.Turn switch
        {
            null => "The draft is over.",
            int t when t == _mySeat => $"Your pick · {s.PointsLeft(_mySeat)} points and {s.ZoneLeft(_mySeat)} start hexes left.",
            int t => $"{_seatName(t)} is picking…",
        };
        _turnLine.AddThemeColorOverride("font_color", s.Turn == _mySeat ? VisualCatalog.MarkerColor : HintColor);
    }

    /// <summary>Why a card can't be picked in turn mode (null when it can, or it's already yours); not your turn isn't a reason.</summary>
    private string? TurnWhy(UnitCard card)
    {
        if (_session is not { } s) return "Press Begin draft to start picking.";
        if (s.Taken.TryGetValue(card.Id, out int by)) return by == _mySeat ? null : $"Taken by {_seatName(by)}.";
        if (s.HasPassed(_mySeat)) return "You're done drafting.";
        if (!s.Options(_mySeat).Contains(card.Id)) return $"{card.Name} doesn't fit your points or start zone.";
        return null;
    }

    private void OnStartPressed()
    {
        if (!_turnMode) { StartRequested?.Invoke(Picked()); return; }
        if (_session is null) { BeginDraftPressed?.Invoke(); return; }
        if (_session.Turn != _mySeat) return;
        if (_session.PointsLeft(_mySeat) > 0 && _session.Options(_mySeat).Count > 0)
        {
            _passConfirm.DialogText = $"You still have {_session.PointsLeft(_mySeat)} points to spend. Stop drafting? Your army is final.";
            _passConfirm.PopupCentered();
            return;
        }
        TurnPassRequested?.Invoke();
    }

    /// <summary>
    /// For an online lobby: the button reads Done (it hands the army back to the lobby) and there is no map picker,
    /// since the host picks the map.
    /// </summary>
    public void SetLobbyMode(bool lobby)
    {
        _lobbyMode = lobby;
        _start.Text = lobby ? "Done" : "Start";
        _mapRow.Visible = !lobby;
        _brokenList.Visible = !lobby && _brokenList.GetChildCount() > 0;
        if (lobby) _mapError.Visible = false;
    }

    /// <summary>
    /// Fills the screen with <paramref name="cards"/> and the preset <paramref name="armies"/>. Picks that are still
    /// known cards are kept, so the last army stays selected; <paramref name="initial"/> is used only when nothing is picked.
    /// </summary>
    public void Setup(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyDictionary<string, Army> armies, int zoneSize, IReadOnlyList<string> initial)
    {
        bool newCards = !ReferenceEquals(cards, _cards);
        _cards = cards;
        _zoneSize = zoneSize;
        foreach (var gone in _picked.Keys.Where(id => !cards.ContainsKey(id)).ToList()) _picked.Remove(gone);
        if (_picked.Values.All(n => n == 0) && !_turnMode) Load(initial);

        foreach (var child in _presets.GetChildren()) { _presets.RemoveChild(child); child.QueueFree(); }
        foreach (var army in armies.Values)
        {
            var ids = army.CardIds;
            var preset = Ui.Button($"Preset: {army.Name}", () => { Load(ids); RefreshArmy(); });
            preset.CustomMinimumSize = new Vector2(0, 36);
            _presets.AddChild(preset);
        }
        var clear = Ui.Button("Clear", () => { _picked.Clear(); RefreshArmy(); });
        clear.CustomMinimumSize = new Vector2(0, 36);
        _presets.AddChild(clear);

        if (newCards) BuildFactionChips();
        RefreshCards();
    }

    /// <summary>Sets the search and filters as a player would (for --draft-query screenshots).</summary>
    public void SetQuery(CardQuery q)
    {
        _text = q.Text;
        _search.Text = q.Text;
        _factions.Clear();
        _factions.UnionWith(q.Factions);
        _kinds.Clear();
        _kinds.UnionWith(q.Kinds);
        _ranged = q.Ranged;
        _special = q.Special;
        _flying = q.Flying;
        _costStep = Math.Max(0, Array.IndexOf(CostSteps, q.MaxCost));
        _sort = q.Sort;
        _sortPicker.Select((int)q.Sort);
        RefreshCards();
    }

    private CardQuery Query() => new()
    {
        Text = _text, Factions = new HashSet<string>(_factions), Kinds = new HashSet<UnitKind>(_kinds),
        Ranged = _ranged, Special = _special, Flying = _flying, MaxCost = CostSteps[_costStep], Sort = _sort,
    };

    /// <summary>
    /// Fills the map dropdown: playable maps by name, broken ones greyed out as "Name (can't be played)" (a broken
    /// saved map by its file name, tagged "· saved"), with the reason as their tooltip. Under the map row, each broken
    /// map is listed as "&lt;file&gt;.json: &lt;reason&gt;", up to <see cref="MaxBrokenLines"/> lines and then "+N more".
    /// <paramref name="pickedId"/> is shown as selected. Clears any message from <see cref="ShowMapError"/>.
    /// </summary>
    public void SetMaps(IReadOnlyList<MapEntry> maps, string pickedId)
    {
        _maps.Clear();
        _mapIds.Clear();
        var brokenMaps = new List<MapEntry>();
        foreach (var map in maps)
        {
            int index = _mapIds.Count;
            string saved = map.BuiltIn || map.Id == MapCatalog.UnsavedId ? "" : " · saved";
            string text = map.Playable ? map.Name + saved : $"{map.Name}{saved} (can't be played)";
            _maps.AddItem(text, index);
            _mapIds.Add(map.Id);
            if (!map.Playable)
            {
                brokenMaps.Add(map);
                _maps.SetItemDisabled(index, true);
                _maps.SetItemTooltip(index, map.Problem ?? "");
            }
            else if (map.Id == MapCatalog.UnsavedId) _maps.SetItemTooltip(index, "Not saved: the map from the map builder.");
            else if (!map.BuiltIn) _maps.SetItemTooltip(index, $"Saved map: {map.Id}.json");
        }
        int picked = _mapIds.IndexOf(pickedId);
        if (picked >= 0) _maps.Select(picked);
        _mapHint.Text = brokenMaps.Count switch
        {
            0 => "",
            1 => "1 map can't be played:",
            int n => $"{n} maps can't be played:",
        };
        foreach (var child in _brokenList.GetChildren()) child.QueueFree();
        foreach (var map in brokenMaps.Take(MaxBrokenLines))
            _brokenList.AddChild(BrokenLine($"{System.IO.Path.GetFileName(map.Path)}: {map.Problem}"));
        if (brokenMaps.Count > MaxBrokenLines) _brokenList.AddChild(BrokenLine($"+{brokenMaps.Count - MaxBrokenLines} more"));
        _brokenList.Visible = brokenMaps.Count > 0 && !_lobbyMode;
        ShowMapError(null);
    }

    /// <summary>Shows why the map just picked couldn't be played (the previous map stays picked), or hides the message.</summary>
    public void ShowMapError(string? text)
    {
        _mapError.Text = text ?? "";
        _mapError.Visible = !string.IsNullOrEmpty(text);
    }

    /// <summary>One line of the broken-map list: on one row, cut short with "…" if too long (the dropdown tooltip has it all).</summary>
    private static Label BrokenLine(string text)
    {
        var line = Ui.Label(text, 13);
        line.AutowrapMode = TextServer.AutowrapMode.Off;
        line.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
        line.ClipText = true;
        line.TooltipText = text;
        line.MouseFilter = MouseFilterEnum.Pass;
        line.AddThemeColorOverride("font_color", ProblemColor);
        return line;
    }

    /// <summary>Picks the map <paramref name="id"/> in the dropdown as a player would (for --pick-map); a broken or unknown map is refused.</summary>
    public void PickMap(string id)
    {
        int index = _mapIds.IndexOf(id);
        if (index < 0 || _maps.IsItemDisabled(index))
        {
            GD.PrintErr($"--pick-map={id}: no playable map with that id on the draft screen.");
            return;
        }
        _maps.Select(index);
        _maps.EmitSignal(OptionButton.SignalName.ItemSelected, (long)index);
    }

    private HFlowContainer Bar()
    {
        // Wraps onto a second line on a narrow screen.
        var bar = new HFlowContainer();
        bar.AddThemeConstantOverride("h_separation", 8);
        bar.AddThemeConstantOverride("v_separation", 6);
        _search = new LineEdit { PlaceholderText = "Search name, ability, kin…", CustomMinimumSize = new Vector2(260, 0), ClearButtonEnabled = true };
        _search.TextChanged += t => { _text = t; RefreshCards(); };
        bar.AddChild(_search);
        _all = Chip(bar, "All", () => { _factions.Clear(); RefreshCards(); });
        _factionChips = new HBoxContainer();
        _factionChips.AddThemeConstantOverride("separation", 8);
        bar.AddChild(_factionChips);
        bar.AddChild(new VSeparator());
        _heroes = Chip(bar, "Heroes", () => { Toggle(_kinds, UnitKind.Hero); RefreshCards(); });
        _squads = Chip(bar, "Squads", () => { Toggle(_kinds, UnitKind.Squad); RefreshCards(); });
        bar.AddChild(new VSeparator());
        _rangedChip = Chip(bar, "Ranged", () => { _ranged = !_ranged; RefreshCards(); });
        _specialChip = Chip(bar, "Special attack", () => { _special = !_special; RefreshCards(); });
        _flyingChip = Chip(bar, "Flying", () => { _flying = !_flying; RefreshCards(); });
        bar.AddChild(new VSeparator());
        _cost = Chip(bar, "Any cost", () => { _costStep = (_costStep + 1) % CostSteps.Length; RefreshCards(); });
        var sortLabel = Ui.Label("Sort:", 14);
        sortLabel.AutowrapMode = TextServer.AutowrapMode.Off;
        sortLabel.VerticalAlignment = VerticalAlignment.Center;
        bar.AddChild(sortLabel);
        _sortPicker = new OptionButton();
        foreach (var name in new[] { "Cost", "Name", "Faction", "Life" }) _sortPicker.AddItem(name);
        _sortPicker.ItemSelected += i => { _sort = (CardSort)(int)i; RefreshCards(); };
        bar.AddChild(_sortPicker);
        _count = Ui.Label("", 14);
        _count.AutowrapMode = TextServer.AutowrapMode.Off;
        _count.VerticalAlignment = VerticalAlignment.Center;
        _count.AddThemeColorOverride("font_color", HintColor);
        bar.AddChild(_count);
        return bar;
    }

    private void BuildFactionChips()
    {
        foreach (var child in _factionChips.GetChildren()) { _factionChips.RemoveChild(child); child.QueueFree(); }
        foreach (var faction in _cards.Values.Select(c => c.Faction).Distinct().Order(StringComparer.OrdinalIgnoreCase))
        {
            var chip = Chip(_factionChips, faction, () => { Toggle(_factions, faction); RefreshCards(); });
            chip.SetMeta("faction", faction);
        }
    }

    private static Button Chip(Container parent, string text, Action onPressed)
    {
        var chip = Ui.Button(text, onPressed);
        chip.CustomMinimumSize = new Vector2(0, 32);
        chip.AddThemeFontSizeOverride("font_size", 14);
        parent.AddChild(chip);
        return chip;
    }

    private static void Toggle<T>(HashSet<T> set, T value)
    {
        if (!set.Remove(value)) set.Add(value);
    }

    private Control CardRow()
    {
        var line = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        line.AddThemeConstantOverride("separation", 6);
        line.AddChild(Arrow("‹", -1));
        _rowScroll = new ScrollContainer
        {
            SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill,
            // Not Disabled: that would make the row at least as tall as its cards, so it could never shrink them to fit.
            VerticalScrollMode = ScrollContainer.ScrollMode.ShowNever,
        };
        _rowScroll.Resized += FitCards;
        // The wheel scrolls the row sideways.
        _rowScroll.GuiInput += e =>
        {
            if (e is not InputEventMouseButton { Pressed: true } b || b.ButtonIndex is not (MouseButton.WheelUp or MouseButton.WheelDown)) return;
            _rowScroll.ScrollHorizontal += (b.ButtonIndex == MouseButton.WheelDown ? 1 : -1) * (int)(_cardWidth / 2);
            _rowScroll.ScrollVertical = 0;
            _rowScroll.AcceptEvent();
        };
        var pad = new MarginContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        pad.AddThemeConstantOverride("margin_top", 22); // room for the "In army" tags
        pad.AddThemeConstantOverride("margin_left", 6);
        _row = new HBoxContainer();
        _row.AddThemeConstantOverride("separation", CardGap);
        pad.AddChild(_row);
        _rowScroll.AddChild(pad);
        line.AddChild(_rowScroll);
        line.AddChild(Arrow("›", 1));

        _empty = new VBoxContainer { Visible = false, Alignment = BoxContainer.AlignmentMode.Center };
        var none = Ui.Label("No cards match.", 18);
        none.HorizontalAlignment = HorizontalAlignment.Center;
        _empty.AddChild(none);
        var clear = Ui.Button("Clear filters", () => SetQuery(new CardQuery { Sort = _sort }));
        clear.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _empty.AddChild(clear);
        _row.AddChild(_empty);
        return line;
    }

    private Button Arrow(string text, int direction)
    {
        var b = Ui.Button(text, () =>
            _rowScroll.ScrollHorizontal += direction * (int)(_cardWidth + CardGap));
        b.CustomMinimumSize = new Vector2(36, 80);
        b.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        b.AddThemeFontSizeOverride("font_size", 28);
        return b;
    }

    private Control ArmyBand()
    {
        var band = new VBoxContainer();
        band.AddThemeConstantOverride("separation", 6);
        band.AddChild(new HSeparator());
        var heading = new HBoxContainer();
        heading.AddThemeConstantOverride("separation", 18);
        var title = Ui.Label("Your army", 20);
        title.AutowrapMode = TextServer.AutowrapMode.Off;
        UiTheme.StyleHeading(title, 20);
        heading.AddChild(title);
        _totals = Ui.Label("", 16);
        _totals.AutowrapMode = TextServer.AutowrapMode.Off;
        _totals.VerticalAlignment = VerticalAlignment.Center;
        heading.AddChild(_totals);
        _reason = Ui.Label("", 15);
        _reason.AutowrapMode = TextServer.AutowrapMode.Off;
        _reason.VerticalAlignment = VerticalAlignment.Center;
        _reason.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _reason.ClipText = true;
        _reason.AddThemeColorOverride("font_color", ProblemColor);
        heading.AddChild(_reason);
        _presets = new HBoxContainer();
        _presets.AddThemeConstantOverride("separation", 8);
        heading.AddChild(_presets);
        band.AddChild(heading);

        var line = new HBoxContainer();
        line.AddThemeConstantOverride("separation", 12);
        var handScroll = new ScrollContainer
        {
            SizeFlagsHorizontal = SizeFlags.ExpandFill, VerticalScrollMode = ScrollContainer.ScrollMode.Disabled,
            CustomMinimumSize = new Vector2(0, ArmyCardWidth * CardView.Aspect + 24),
        };
        var pad = new MarginContainer();
        pad.AddThemeConstantOverride("margin_top", 10);
        pad.AddThemeConstantOverride("margin_right", 10);
        _hand = new HBoxContainer();
        _hand.AddThemeConstantOverride("separation", 14);
        pad.AddChild(_hand);
        handScroll.AddChild(pad);
        line.AddChild(handScroll);
        _start = Ui.Button("Start", OnStartPressed);
        _start.CustomMinimumSize = new Vector2(160, 52);
        _start.AddThemeFontSizeOverride("font_size", 22);
        _start.SizeFlagsVertical = SizeFlags.ShrinkEnd;
        _start.Disabled = true; // until Setup shows a legal army
        line.AddChild(_start);
        band.AddChild(line);
        return band;
    }

    private void Load(IReadOnlyList<string> ids)
    {
        _picked.Clear();
        foreach (var id in ids)
            if (_cards.TryGetValue(id, out var card))
                _picked[id] = card.Unique ? 1 : _picked.GetValueOrDefault(id) + 1;
    }

    /// <summary>The picked card ids in card-list order, which is also the order figures deploy in.</summary>
    private List<string> Picked() => _cards.Keys.SelectMany(id => Enumerable.Repeat(id, _picked.GetValueOrDefault(id))).ToList();

    private void OnCardClicked(UnitCard card)
    {
        if (_turnMode)
        {
            if (_session?.Turn == _mySeat && !_picked.ContainsKey(card.Id) && TurnWhy(card) is null)
            {
                SoundBank.Play(Sfx.Click);
                TurnPickRequested?.Invoke(card.Id);
            }
            return;
        }
        int n = _picked.GetValueOrDefault(card.Id);
        if (card.Unique && n > 0) _picked[card.Id] = 0;
        else if (WhyNotAdd(card) is null) _picked[card.Id] = n + 1;
        else return;
        SoundBank.Play(Sfx.Click);
        RefreshArmy();
    }

    /// <summary>Why <paramref name="card"/> can't join the army now (over the budget, or the start zone is full), or null.</summary>
    private string? WhyNotAdd(UnitCard card)
    {
        if (_turnMode) return TurnWhy(card);
        if (card.Unique && _picked.GetValueOrDefault(card.Id) > 0) return null;
        var ids = Picked().Append(card.Id).ToList();
        return Draft.Validate(_cards, ids, _rules.ArmyPoints, _zoneSize, _rules.DraftStyle);
    }

    /// <summary>Rebuilds the card row from the query, then the army.</summary>
    private void RefreshCards()
    {
        if (_row is null) return;
        foreach (var view in _shown.Values) { _row.RemoveChild(view); view.QueueFree(); }
        _shown.Clear();
        var found = CardSearch.Find(_cards, Query());
        foreach (var card in found)
        {
            var view = new CardView(card, CardSize.Full, _cardWidth) { MouseDefaultCursorShape = CursorShape.PointingHand };
            view.Clicked += () => OnCardClicked(card);
            _row.AddChild(view);
            _shown[card.Id] = view;
        }
        _empty.Visible = found.Count == 0;
        _count.Text = found.Count == _cards.Count ? $"· {_cards.Count} cards" : $"· {found.Count} of {_cards.Count} cards";
        _all.Modulate = _factions.Count == 0 ? VisualCatalog.MarkerColor : Colors.White;
        foreach (var chip in _factionChips.GetChildren().OfType<Button>())
            chip.Modulate = _factions.Contains((string)chip.GetMeta("faction")) ? VisualCatalog.MarkerColor : Colors.White;
        Lit(_heroes, _kinds.Contains(UnitKind.Hero));
        Lit(_squads, _kinds.Contains(UnitKind.Squad));
        Lit(_rangedChip, _ranged);
        Lit(_specialChip, _special);
        Lit(_flyingChip, _flying);
        _cost.Text = CostSteps[_costStep] is int max ? $"Up to {max} pts" : "Any cost";
        Lit(_cost, _costStep > 0);
        if (_search.Text != _text) _search.Text = _text;
        RefreshArmy();
    }

    /// <summary>Sizes the row's cards to the height the row has (room for the tags and scroll bar), rebuilding them if it changed.</summary>
    private void FitCards()
    {
        float w = Mathf.Clamp((_rowScroll.Size.Y - 50) / CardView.Aspect, MinCardWidth, CardView.FullWidth);
        if (Mathf.Abs(w - _cardWidth) < 6) return;
        _cardWidth = w;
        Callable.From(RefreshCards).CallDeferred(); // not while the container is sorting
    }

    private static void Lit(Button chip, bool on) => chip.Modulate = on ? VisualCatalog.MarkerColor : Colors.White;

    /// <summary>The army band, and each shown card's picked and dimmed state.</summary>
    private void RefreshArmy()
    {
        foreach (var (id, view) in _shown)
        {
            view.SetPicked(_picked.GetValueOrDefault(id));
            view.SetDimmed(WhyNotAdd(view.Card));
            int? by = _turnMode && _session is { } s && s.Taken.TryGetValue(id, out int seat) && seat != _mySeat ? seat : null;
            view.SetTakenBy(by is int b ? _seatName(b) : null, by is int c ? _seatColor(c) : Colors.White);
        }
        foreach (var child in _hand.GetChildren()) { _hand.RemoveChild(child); child.QueueFree(); }
        foreach (var id in Picked())
        {
            var card = _cards[id];
            var holder = new Control { CustomMinimumSize = new Vector2(ArmyCardWidth, ArmyCardWidth * CardView.Aspect) };
            holder.AddChild(new CardView(card, CardSize.Compact, ArmyCardWidth) { HoverPreview = true });
            var remove = Ui.Button("✕", () => { _picked[id] = Math.Max(0, _picked.GetValueOrDefault(id) - 1); RefreshArmy(); });
            remove.CustomMinimumSize = new Vector2(26, 26);
            remove.TooltipText = card.Unique ? $"Take {card.Name} out" : $"Take one {card.Name} out";
            remove.Position = new Vector2(ArmyCardWidth - 16, -10);
            remove.Visible = !_turnMode; // turn-draft picks are final
            holder.AddChild(remove);
            _hand.AddChild(holder);
        }
        var ids = Picked();
        _totals.Text = $"{Draft.Cost(_cards, ids)} / {_rules.ArmyPoints} points · {Draft.Figures(_cards, ids)} of {_zoneSize} figures";
        var reason = Draft.Validate(_cards, ids, _rules.ArmyPoints, _zoneSize, _rules.DraftStyle);
        _reason.Text = reason ?? "";
        _reason.TooltipText = reason ?? "";
        _start.Disabled = reason is not null;
        if (_turnMode)
        {
            _reason.Text = _reason.TooltipText = "";
            _start.Text = _session is null ? "Begin draft" : "Done drafting";
            _start.Disabled = _session is { } s && (s.Turn != _mySeat || s.PicksOf(_mySeat).IsEmpty);
            _start.TooltipText = _session is null ? "Lock the map and start taking turns." : "Stop picking: your army is final.";
        }
        else
        {
            _start.Text = _lobbyMode ? "Done" : "Start";
            _start.TooltipText = "";
        }
    }
}
