using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Net;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The lobby before an online match, as one player sees it: the map, the seats with who sits there, their team and
/// whether they're ready, and (when the host shows them) the armies. The host also picks the map, opens, closes and
/// gives seats to the computer, sets teams, and starts the match. Everything here is a request: GameController sends
/// it to the host, and the lobby is shown again as the host has it (<see cref="Show"/>).
/// </summary>
public partial class LobbyPanel : Control
{
    public event Action? DraftPressed;
    public event Action<bool>? ReadyToggled;
    public event Action? StartPressed;
    public event Action? LeavePressed;
    public event Action<string>? MapPicked;
    public event Action<int, SeatKind>? SeatKindPicked;
    public event Action<int, int>? TeamPicked;
    public event Action<bool>? ArmiesShownToggled;
    /// <summary>The host asks a computer seat to draft again (armies shown).</summary>
    public event Action<int>? DraftAgainPressed;
    /// <summary>The host changed the match settings.</summary>
    public event Action<MatchRules>? RulesPicked;
    /// <summary>The host starts the turn draft (one per match).</summary>
    public event Action? StartDraftPressed;
    /// <summary>The host removes the player in this seat.</summary>
    public event Action<int>? KickPressed;

    private static readonly SeatKind[] HostKinds = [SeatKind.Open, SeatKind.Computer, SeatKind.Closed];
    private static readonly Color HintColor = new(0.75f, 0.75f, 0.78f);

    private Label _heading = null!, _why = null!, _message = null!, _address = null!;
    private HBoxContainer _settings = null!;
    private MatchRulesEditor _rules = null!;
    private VBoxContainer _seats = null!;
    private Button _draft = null!, _ready = null!, _start = null!, _startDraft = null!;
    private bool _imReady;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(860, 0) };
        box.AddThemeConstantOverride("separation", 10);
        _heading = Ui.Heading("Lobby", 28);
        box.AddChild(_heading);
        _settings = new HBoxContainer();
        _settings.AddThemeConstantOverride("separation", 12);
        box.AddChild(_settings);
        _rules = new MatchRulesEditor();
        _rules.Changed += r => Callable.From(() => RulesPicked?.Invoke(r)).CallDeferred();
        box.AddChild(_rules);
        _seats = new VBoxContainer();
        _seats.AddThemeConstantOverride("separation", 4);
        box.AddChild(_seats);

        var buttons = new HBoxContainer();
        buttons.AddThemeConstantOverride("separation", 10);
        _draft = Ui.Button("Draft my army", () => DraftPressed?.Invoke());
        _draft.CustomMinimumSize = new Vector2(180, 40);
        buttons.AddChild(_draft);
        _startDraft = Ui.Button("Start draft", () => StartDraftPressed?.Invoke());
        _startDraft.CustomMinimumSize = new Vector2(160, 40);
        _startDraft.TooltipText = "Everyone takes turns picking cards; each card goes to one army.";
        buttons.AddChild(_startDraft);
        _ready = Ui.Button("Ready", () => ReadyToggled?.Invoke(!_imReady));
        buttons.AddChild(_ready);
        buttons.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        _start = Ui.Button("Start match", () => StartPressed?.Invoke());
        _start.CustomMinimumSize = new Vector2(180, 40);
        buttons.AddChild(_start);
        buttons.AddChild(Ui.Button("Leave", () => LeavePressed?.Invoke()));
        box.AddChild(buttons);

        _why = Ui.Label("", 14);
        _why.AddThemeColorOverride("font_color", HintColor);
        box.AddChild(_why);
        _message = Ui.Label("", 14);
        _message.AddThemeColorOverride("font_color", UiTheme.Problem);
        _message.Visible = false;
        box.AddChild(_message);
        _address = Ui.Label("", 14);
        box.AddChild(_address);

        Ui.FillCentered(this, Ui.Panel(box), dim: false);
        Visible = false;
    }

    /// <summary>Esc: the same as Leave.</summary>
    public void Leave() => LeavePressed?.Invoke();

    /// <summary>A line in red, such as why the host refused an army; null hides it.</summary>
    public void SetMessage(string? text)
    {
        _message.Text = text ?? "";
        _message.Visible = !string.IsNullOrEmpty(text);
    }

    /// <summary>
    /// Shows <paramref name="view"/> for the player in <paramref name="mySeat"/>. The host gets the controls and
    /// <paramref name="hostAddress"/> (the line telling friends where to connect); <paramref name="maps"/> are the maps it
    /// may pick from.
    /// </summary>
    public void Show(LobbyView view, int mySeat, bool isHost, IReadOnlyList<MapEntry> maps,
        IReadOnlyDictionary<string, UnitCard> cards, string? hostAddress)
    {
        var lobby = view.Lobby;
        string hostName = lobby.Seats[0].Name ?? "";
        _heading.Text = $"Lobby: {lobby.MapName}";

        foreach (var child in _settings.GetChildren()) child.QueueFree();
        _settings.AddChild(Caption($"Host: {hostName}"));
        _settings.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        if (isHost)
        {
            _settings.AddChild(Caption("Map:"));
            var playable = maps.Where(m => m.Playable).ToList();
            _settings.AddChild(Picker(playable.Select(m => m.Name), playable.FindIndex(m => m.Id == lobby.MapId),
                i => MapPicked?.Invoke(playable[i].Id), 240));
            _settings.AddChild(Caption("Armies while drafting:"));
            var shown = Picker(["Hidden", "Shown"], lobby.ArmiesShown ? 1 : 0, i => ArmiesShownToggled?.Invoke(i == 1), 130);
            if (lobby.Rules.DraftStyle == DraftStyle.OnePerMatch)
            {
                shown.Disabled = true;
                shown.TooltipText = "Picks are public in a turn draft.";
            }
            _settings.AddChild(shown);
        }
        else if (lobby.Rules.DraftStyle != DraftStyle.OnePerMatch)
            _settings.AddChild(Caption($"Armies while drafting: {(lobby.ArmiesShown ? "Shown" : "Hidden")}"));
        _rules.ReadOnly = !isHost;
        _rules.Rules = lobby.Rules;

        foreach (var child in _seats.GetChildren()) child.QueueFree();
        foreach (var seat in lobby.Seats)
        {
            if (seat.Kind == SeatKind.Closed && !isHost) continue;
            _seats.AddChild(SeatRow(seat, seat.Index == mySeat, isHost, lobby, cards));
        }

        var me = lobby.Seats[mySeat];
        _imReady = me.Ready;
        _ready.Text = me.Ready ? "Not ready" : "Ready";
        _ready.Disabled = me.Army.IsDefaultOrEmpty && !me.Ready;
        bool turns = lobby.Rules.DraftStyle == DraftStyle.OnePerMatch;
        _draft.Text = turns ? "Open the draft" : "Draft my army";
        _draft.Disabled = turns && lobby.TurnDraft is not { Done: false };
        _startDraft.Visible = isHost && turns && lobby.TurnDraft is not { Done: false };
        _startDraft.Text = lobby.TurnDraft is { Done: true } ? "Draft again" : "Start draft";
        _startDraft.Disabled = lobby.Seats.Any(s => s.Kind == SeatKind.Open);
        _start.Visible = isHost;
        string? why = lobby.WhyNotStart();
        _start.Disabled = why is not null;
        _why.Text = isHost ? why ?? "Everyone is ready." : "The host starts the match once everyone is ready.";
        _address.Visible = isHost && hostAddress is not null;
        _address.Text = hostAddress ?? "";
    }

    private Control SeatRow(Seat seat, bool mine, bool isHost, Lobby lobby, IReadOnlyDictionary<string, UnitCard> cards)
    {
        var column = new VBoxContainer();
        column.AddThemeConstantOverride("separation", 2);
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 12);
        row.AddChild(Fixed($"Seat {seat.Index + 1}", 70));
        string name = seat.Kind switch
        {
            SeatKind.Open => "Open",
            SeatKind.Closed => "Closed",
            _ => (seat.Name ?? "") + (mine ? " (you)" : "") + (seat.Away ? " (away)" : ""),
        };
        var nameLabel = Fixed(name, 220);
        if (seat.Kind is SeatKind.Open or SeatKind.Closed) nameLabel.AddThemeColorOverride("font_color", HintColor);
        row.AddChild(nameLabel);

        if (seat.Kind != SeatKind.Closed)
        {
            if (isHost)
            {
                int index = seat.Index;
                row.AddChild(Picker(Enumerable.Range(1, Constants.MaxPlayers).Select(t => $"Team {t}"), seat.Team,
                    t => TeamPicked?.Invoke(index, t), 110));
            }
            else row.AddChild(Fixed($"Team {seat.Team + 1}", 110));
        }
        else row.AddChild(Fixed("", 110));

        string status = seat.Kind switch
        {
            SeatKind.Human => seat.Ready ? "Ready" : "Drafting...",
            SeatKind.Computer => lobby.Rules.DraftStyle == DraftStyle.OnePerMatch && lobby.TurnDraft is not { Done: true } ? "Drafting..." : "Ready",
            _ => "",
        };
        var statusLabel = Fixed(status, 110);
        if (status == "Ready") statusLabel.AddThemeColorOverride("font_color", UiTheme.TarnishedGold);
        row.AddChild(statusLabel);

        if (isHost && seat.Index != 0 && seat.Kind != SeatKind.Human)
        {
            int index = seat.Index;
            row.AddChild(Picker(HostKinds.Select(k => k.ToString()), Array.IndexOf(HostKinds, seat.Kind),
                i => SeatKindPicked?.Invoke(index, HostKinds[i]), 130));
        }
        if (isHost && seat.Index != 0 && seat.Kind == SeatKind.Human)
        {
            int index = seat.Index;
            row.AddChild(Ui.Button("Kick", () => KickPressed?.Invoke(index)));
        }
        if (isHost && lobby.ArmiesShown && seat.Kind == SeatKind.Computer)
        {
            int index = seat.Index;
            row.AddChild(Ui.Button("Draft again", () => DraftAgainPressed?.Invoke(index)));
        }
        column.AddChild(row);

        if (!seat.Army.IsDefaultOrEmpty && seat.Army.All(cards.ContainsKey))
        {
            var army = Ui.Label($"Army: {string.Join(", ", seat.Army.Select(id => cards[id].Name))} · {Draft.Cost(cards, seat.Army)} points", 13);
            army.AddThemeColorOverride("font_color", HintColor);
            var indent = new MarginContainer();
            indent.AddThemeConstantOverride("margin_left", 82);
            indent.AddChild(army);
            column.AddChild(indent);
        }
        return column;
    }

    /// <summary>A dropdown whose choice is reported after its signal (the handler rebuilds this panel).</summary>
    private static OptionButton Picker(IEnumerable<string> items, int selected, Action<int> picked, int width)
    {
        var o = new OptionButton { CustomMinimumSize = new Vector2(width, 0) };
        o.AddThemeFontSizeOverride("font_size", 15);
        o.GetPopup().AddThemeFontSizeOverride("font_size", 15);
        foreach (var item in items) o.AddItem(item);
        if (selected >= 0) o.Select(selected);
        o.ItemSelected += i =>
        {
            if (i == selected) return;
            Callable.From(() => picked((int)i)).CallDeferred();
        };
        return o;
    }

    private static Label Caption(string text)
    {
        var l = Ui.Label(text, 15);
        l.AutowrapMode = TextServer.AutowrapMode.Off;
        l.VerticalAlignment = VerticalAlignment.Center;
        return l;
    }

    private static Label Fixed(string text, int width)
    {
        var l = Caption(text);
        l.CustomMinimumSize = new Vector2(width, 0);
        l.ClipText = true;
        return l;
    }
}
