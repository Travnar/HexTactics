using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Builds the human's army: one row per card with an Add/Remove toggle, the preset armies, the point total and
/// figure count, and the reason the army isn't legal yet. <b>Start</b> is enabled only for a legal army and raises
/// <see cref="StartRequested"/> with the chosen card ids, in card-list order. The rules (<see cref="Draft"/>) decide legality.
/// Above the army, a dropdown picks the map (<see cref="SetMaps"/>); maps that can't be played are greyed out, and
/// each one's file and reason is listed under it. Picking one raises <see cref="MapPicked"/>, and GameController calls <see cref="Setup"/> again
/// with that map's start zone size.
/// </summary>
public partial class DraftPanel : VBoxContainer
{
    public event Action<IReadOnlyList<string>>? StartRequested;
    /// <summary>Raised with a map id when the player picks a playable map other than the current one.</summary>
    public event Action<string>? MapPicked;

    private static readonly Color RowColor = new(0.12f, 0.10f, 0.085f, 0.92f);       // worn leather
    private static readonly Color PickedRowColor = new(0.27f, 0.17f, 0.08f, 0.95f);  // warm bronze: in your army

    private IReadOnlyDictionary<string, UnitCard> _cards = new Dictionary<string, UnitCard>();
    private int _zoneSize;
    // How many of each card are picked: a unique card 0 or 1, a common card any number.
    private readonly Dictionary<string, int> _picked = new();
    private readonly Dictionary<string, (StyleBoxFlat Style, Button Toggle, Button? Minus, Label? Count)> _rows = new();

    private VBoxContainer _list = null!;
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
    /// <summary>How tall the scrolling card list is, in pixels: about five cards.</summary>
    private const int CardListHeight = 440;
    private static readonly Color HintColor = new(0.75f, 0.75f, 0.78f);
    private static readonly Color ProblemColor = UiTheme.Problem;
    private readonly List<string> _mapIds = new();

    /// <summary>The map dropdown (for the --open=draft-maps screenshot option).</summary>
    public OptionButton MapPicker => _maps;

    public override void _Ready()
    {
        AddThemeConstantOverride("separation", 8);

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
        _mapHint.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _mapHint.VerticalAlignment = VerticalAlignment.Center;
        _mapHint.AddThemeColorOverride("font_color", HintColor);
        mapRow.AddChild(_mapHint);
        AddChild(mapRow);
        _brokenList = new VBoxContainer { Visible = false };
        _brokenList.AddThemeConstantOverride("separation", 0);
        AddChild(_brokenList);
        _mapError = Ui.Label("", 14);
        _mapError.AddThemeColorOverride("font_color", ProblemColor);
        _mapError.Visible = false;
        AddChild(_mapError);

        _presets = new HBoxContainer();
        _presets.AddThemeConstantOverride("separation", 12);
        AddChild(_presets);

        // The card list scrolls, so the totals and Start button stay on screen however many cards there are.
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 4);
        var scroll = new ScrollContainer
        {
            CustomMinimumSize = new Vector2(0, CardListHeight),
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled,
        };
        scroll.AddChild(_list);
        AddChild(scroll);

        _totals = Ui.Label("", 18);
        AddChild(_totals);
        _reason = Ui.Label("", 15);
        _reason.AddThemeColorOverride("font_color", new Color(1f, 0.55f, 0.45f));
        AddChild(_reason);

        _start = Ui.Button("Start", () => StartRequested?.Invoke(Picked()));
        _start.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _start.Disabled = true; // until Setup shows a legal army
        AddChild(_start);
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
        _cards = cards;
        _zoneSize = zoneSize;
        foreach (var gone in _picked.Keys.Where(id => !cards.ContainsKey(id)).ToList()) _picked.Remove(gone);
        if (_picked.Count == 0) Load(initial);

        foreach (var child in _presets.GetChildren()) child.QueueFree();
        var label = Ui.Label("Presets:", 15);
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        _presets.AddChild(label);
        foreach (var army in armies.Values)
        {
            var ids = army.CardIds;
            _presets.AddChild(Ui.Button(army.Name, () => { Load(ids); Refresh(); }));
        }

        foreach (var child in _list.GetChildren()) child.QueueFree();
        _rows.Clear();
        foreach (var card in cards.Values) _list.AddChild(Row(card));
        Refresh();
    }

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

    private Control Row(UnitCard card)
    {
        var text = Ui.Rich(14);
        text.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        text.MouseFilter = MouseFilterEnum.Ignore;
        var color = Ui.Hex(VisualCatalog.FactionColor(card.Faction));
        string kind = card.FigureCount > 1 ? $"{card.Kind} of {card.FigureCount}" : card.Kind.ToString();
        text.Text =
            $"[b][color=#{color}]{card.Name}[/color][/b]  [i]{card.Faction} {kind}[/i]  ·  [b]{card.Points} points[/b]  {UnitCardPanel.TypeLine(card)}\n" +
            $"Life {card.Life} · Move {card.Move} · Range {card.Range} · Attack {card.Attack} · Defense {card.Defense}\n" +
            UnitCardPanel.AbilityLines(card);

        var id = card.Id;
        var line = new HBoxContainer();
        line.AddThemeConstantOverride("separation", 12);
        line.AddChild(text);
        Button toggle;
        Button? minus = null;
        Label? count = null;
        if (card.Unique)
        {
            // A unique card is in the army or not.
            toggle = Ui.Button("Add", () => { _picked[id] = _picked.GetValueOrDefault(id) > 0 ? 0 : 1; Refresh(); });
            toggle.CustomMinimumSize = new Vector2(100, 36);
        }
        else
        {
            // A common card can be taken again: - count +.
            minus = Ui.Button("-", () => { _picked[id] = Math.Max(0, _picked.GetValueOrDefault(id) - 1); Refresh(); });
            minus.CustomMinimumSize = new Vector2(36, 36);
            minus.SizeFlagsVertical = SizeFlags.ShrinkCenter;
            count = Ui.Label("0", 16);
            count.CustomMinimumSize = new Vector2(24, 0);
            count.HorizontalAlignment = HorizontalAlignment.Center;
            count.SizeFlagsVertical = SizeFlags.ShrinkCenter;
            toggle = Ui.Button("+", () => { _picked[id] = _picked.GetValueOrDefault(id) + 1; Refresh(); });
            toggle.CustomMinimumSize = new Vector2(36, 36);
            line.AddChild(minus);
            line.AddChild(count);
        }
        toggle.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        line.AddChild(toggle);

        var row = Ui.Panel(line, RowColor);
        var style = (StyleBoxFlat)row.GetThemeStylebox("panel");
        style.ContentMarginTop = 6;
        style.ContentMarginBottom = 6;
        _rows[id] = (style, toggle, minus, count);
        return row;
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

    private void Refresh()
    {
        foreach (var (id, (style, toggle, minus, count)) in _rows)
        {
            int n = _picked.GetValueOrDefault(id);
            style.BgColor = n > 0 ? PickedRowColor : RowColor;
            if (count is null) toggle.Text = n > 0 ? "Remove" : "Add";
            else
            {
                count.Text = n.ToString();
                minus!.Disabled = n == 0;
            }
        }
        var ids = Picked();
        _totals.Text = $"Points {Draft.Cost(_cards, ids)} / {Constants.ArmyPointBudget} · {Draft.Figures(_cards, ids)} figures";
        var reason = Draft.Validate(_cards, ids, Constants.ArmyPointBudget, _zoneSize);
        _reason.Text = reason ?? "";
        _reason.Visible = reason is not null;
        _start.Disabled = reason is not null;
    }
}
