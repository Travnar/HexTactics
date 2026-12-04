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
/// </summary>
public partial class DraftPanel : VBoxContainer
{
    public event Action<IReadOnlyList<string>>? StartRequested;

    private static readonly Color RowColor = new(0.14f, 0.15f, 0.18f, 0.9f);
    private static readonly Color PickedRowColor = new(0.18f, 0.27f, 0.20f, 0.95f);

    private IReadOnlyDictionary<string, UnitCard> _cards = new Dictionary<string, UnitCard>();
    private int _zoneSize;
    private readonly HashSet<string> _picked = new();
    private readonly Dictionary<string, (StyleBoxFlat Style, Button Toggle)> _rows = new();

    private VBoxContainer _list = null!;
    private HBoxContainer _presets = null!;
    private Label _totals = null!;
    private Label _reason = null!;
    private Button _start = null!;

    public override void _Ready()
    {
        AddThemeConstantOverride("separation", 8);

        _presets = new HBoxContainer();
        _presets.AddThemeConstantOverride("separation", 12);
        AddChild(_presets);

        _list = new VBoxContainer();
        _list.AddThemeConstantOverride("separation", 4);
        AddChild(_list);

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
    /// Fills the screen with <paramref name="cards"/> and the preset <paramref name="armies"/>. Picks that are still
    /// known cards are kept, so the last army stays selected; <paramref name="initial"/> is used only when nothing is picked.
    /// </summary>
    public void Setup(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyDictionary<string, Army> armies, int zoneSize, IReadOnlyList<string> initial)
    {
        _cards = cards;
        _zoneSize = zoneSize;
        _picked.RemoveWhere(id => !cards.ContainsKey(id));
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

    private Control Row(UnitCard card)
    {
        var text = Ui.Rich(14);
        text.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        text.MouseFilter = MouseFilterEnum.Ignore;
        var color = Ui.Hex(VisualCatalog.FactionColor(card.Faction));
        string kind = card.FigureCount > 1 ? $"{card.Kind} of {card.FigureCount}" : card.Kind.ToString();
        text.Text =
            $"[b][color=#{color}]{card.Name}[/color][/b]  [i]{card.Faction} {kind}[/i]  ·  [b]{card.Points} points[/b]\n" +
            $"Life {card.Life} · Move {card.Move} · Range {card.Range} · Attack {card.Attack} · Defense {card.Defense}\n" +
            $"[b]{card.AbilityName}:[/b] {card.AbilityText}";

        var id = card.Id;
        var toggle = Ui.Button("Add", () => { if (!_picked.Remove(id)) _picked.Add(id); Refresh(); });
        toggle.CustomMinimumSize = new Vector2(100, 36);
        toggle.SizeFlagsVertical = SizeFlags.ShrinkCenter;

        var line = new HBoxContainer();
        line.AddThemeConstantOverride("separation", 12);
        line.AddChild(text);
        line.AddChild(toggle);

        var row = Ui.Panel(line, RowColor);
        var style = (StyleBoxFlat)row.GetThemeStylebox("panel");
        style.ContentMarginTop = 6;
        style.ContentMarginBottom = 6;
        _rows[id] = (style, toggle);
        return row;
    }

    private void Load(IReadOnlyList<string> ids)
    {
        _picked.Clear();
        foreach (var id in ids)
            if (_cards.ContainsKey(id)) _picked.Add(id);
    }

    /// <summary>The picked card ids in card-list order, which is also the order figures deploy in.</summary>
    private List<string> Picked() => _cards.Keys.Where(_picked.Contains).ToList();

    private void Refresh()
    {
        foreach (var (id, (style, toggle)) in _rows)
        {
            bool picked = _picked.Contains(id);
            style.BgColor = picked ? PickedRowColor : RowColor;
            toggle.Text = picked ? "Remove" : "Add";
        }
        var ids = Picked();
        _totals.Text = $"Points {Draft.Cost(_cards, ids)} / {Constants.ArmyPointBudget} · {Draft.Figures(_cards, ids)} figures";
        var reason = Draft.Validate(_cards, ids, Constants.ArmyPointBudget, _zoneSize);
        _reason.Text = reason ?? "";
        _reason.Visible = reason is not null;
        _start.Disabled = reason is not null;
    }
}
