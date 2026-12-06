using System;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The marker holder beside your row of cards while you place orders: the coins I, II and III, and the Feint, which is
/// never revealed, then <b>Confirm orders</b>. Drag a coin onto one of your cards (<see cref="OrderDrag"/>), or click it
/// (<see cref="ChipPressed"/>: GameController picks it up in the <see cref="OrderDraft"/>) and then click a card or a
/// figure. Placed coins dim; the picked one glows. Confirm is enabled once every coin is placed.
/// </summary>
public partial class OrderTray : Control
{
    private const float CoinSize = 56;

    public event Action<int>? ChipPressed;
    public event Action? Confirmed;

    /// <summary>A unit's short name, for a placed coin's tooltip.</summary>
    public Func<string, string> UnitName { get; set; } = id => id;

    /// <summary>The holder's panel, so the HUD can place it beside your row.</summary>
    public Control Panel { get; private set; } = null!;

    private Label _title = null!;
    private HBoxContainer _chipRow = null!;
    private Chip[] _chips = Array.Empty<Chip>();
    private Button _confirm = null!;
    private OrderDraft? _draft;

    public override void _Ready()
    {
        MouseFilter = MouseFilterEnum.Ignore;
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(300, 0) };
        box.AddThemeConstantOverride("separation", 8);
        _title = Ui.Label("", 18);
        UiTheme.StyleHeading(_title, 18);
        _title.AutowrapMode = TextServer.AutowrapMode.Off;
        box.AddChild(_title);
        var hint = Ui.Label("Drag I, II, III and the Feint onto your cards, or pick one and click a card or figure. The Feint is never revealed.", 13);
        hint.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        hint.CustomMinimumSize = new Vector2(300, 0);
        box.AddChild(hint);
        _chipRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _chipRow.AddThemeConstantOverride("separation", 12);
        box.AddChild(_chipRow);
        var confirmRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _confirm = Ui.Button("Confirm orders", () =>
        {
            if (_draft is not { Complete: true }) return;
            Visible = false;
            Confirmed?.Invoke();
        });
        confirmRow.AddChild(_confirm);
        box.AddChild(confirmRow);
        Panel = Ui.Panel(box);
        AddChild(Panel);
        Visible = false;
    }

    public void Open(OrderDraft draft, int round)
    {
        _draft = draft;
        _title.Text = $"Round {round} · place orders";
        if (_chips.Length != draft.Slots)
        {
            foreach (var c in _chips) c.QueueFree();
            _chips = new Chip[draft.Slots];
            for (int i = 0; i < _chips.Length; i++)
            {
                int slot = i;
                _chips[i] = new Chip(slot, Hud.MarkerLabel(slot));
                _chips[i].Clicked += () => ChipPressed?.Invoke(slot);
                _chipRow.AddChild(_chips[i]);
            }
        }
        Refresh();
        Visible = true;
    }

    /// <summary>Redraws the coins from the draft: the picked one glowing, placed ones dimmed with their unit as tooltip.</summary>
    public void Refresh()
    {
        if (_draft is null) return;
        for (int i = 0; i < _chips.Length; i++)
        {
            var placed = _draft[i];
            _chips[i].Show(_draft.Picked == i, placed is not null);
            string what = i >= Constants.OrdersPerRound ? "The Feint: never revealed, it does nothing but keep your opponents guessing." : $"Order {Hud.Numeral(i)}.";
            _chips[i].TooltipText = placed is { } p ? $"{what} On {UnitName(p.UnitId)}: drag it elsewhere, or click to pick it up." : what;
        }
        _confirm.Disabled = !_draft.Complete;
    }

    public void Close() => Visible = false;

    /// <summary>One coin in the holder: click to pick it up, or drag it onto a card.</summary>
    private partial class Chip : PanelContainer
    {
        public event Action? Clicked;
        private readonly int _slot;
        private readonly string _face;

        public Chip(int slot, string face)
        {
            _slot = slot;
            _face = face;
            MouseFilter = MouseFilterEnum.Stop;
            MouseDefaultCursorShape = CursorShape.PointingHand;
            Show(false, false);
        }

        public void Show(bool picked, bool placed)
        {
            OrderDrag.StyleCoin(this, _face, CoinSize, glowing: picked);
            Modulate = placed && !picked ? new Color(1, 1, 1, 0.35f) : Colors.White;
        }

        public override Variant _GetDragData(Vector2 atPosition)
        {
            SetDragPreview(OrderDrag.Preview(_face, CoinSize));
            return OrderDrag.Data(_slot);
        }

        public override void _GuiInput(InputEvent e)
        {
            // On release, so a press that turns into a drag isn't also a click.
            if (e is not InputEventMouseButton { Pressed: false, ButtonIndex: MouseButton.Left }) return;
            AcceptEvent();
            Clicked?.Invoke();
        }
    }
}
