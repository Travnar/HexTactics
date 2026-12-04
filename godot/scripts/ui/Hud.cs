using System;
using System.Linq;
using System.Text;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// All on-screen UI, under one themed root (<see cref="UiTheme"/>). The match HUD sits in <see cref="MatchLayer"/>,
/// which freezes while the game is paused; the screens and menus sit in a layer above it that keeps running.
/// GameController fills it in and listens to its events; <see cref="AppFlow"/> decides which screens show.
/// </summary>
public partial class Hud : CanvasLayer
{
    /// <summary>The match HUD: status, log, card, dice and the in-match panels.</summary>
    public Control MatchLayer { get; private set; } = null!;
    public TitleScreen Title { get; private set; } = null!;
    public PauseMenu Pause { get; private set; } = null!;
    public SettingsPanel SettingsPanel { get; private set; } = null!;
    public HowToPlayPanel HowToPlay { get; private set; } = null!;
    public UnitCardPanel Card { get; private set; } = null!;
    public DiceTray Dice { get; private set; } = null!;
    public InitiativePanel Initiative { get; private set; } = null!;
    public AttackPanel Attack { get; private set; } = null!;
    public MovePanel Move { get; private set; } = null!;
    public OrderTray Orders { get; private set; } = null!;
    public StartPanel Start { get; private set; } = null!;
    public GameOverPanel GameOver { get; private set; } = null!;
    public Button EndButton { get; private set; } = null!;

    public event Action? EndActivationPressed;

    private RichTextLabel _status = null!;
    private RichTextLabel _log = null!;
    private Label _message = null!;
    private PanelContainer _banner = null!;
    private Label _bannerText = null!;

    public override void _Ready()
    {
        var root = new Control { Name = "Root", Theme = UiTheme.Build(), MouseFilter = Control.MouseFilterEnum.Ignore };
        root.SetAnchorsAndOffsetsPreset(Control.LayoutPreset.FullRect);
        AddChild(root);
        MatchLayer = NewLayer("Match", Node.ProcessModeEnum.Inherit);
        root.AddChild(MatchLayer);
        var menus = NewLayer("Menus", Node.ProcessModeEnum.Always);
        root.AddChild(menus);
        BuildMatchHud(MatchLayer);

        GameOver = new GameOverPanel();
        menus.AddChild(GameOver);
        Start = new StartPanel { Visible = false };
        Start.SetAnchorsPreset(Control.LayoutPreset.FullRect);
        menus.AddChild(Start);
        Title = new TitleScreen { Visible = false };
        menus.AddChild(Title);
        Pause = new PauseMenu { Visible = false };
        menus.AddChild(Pause);
        HowToPlay = new HowToPlayPanel();
        menus.AddChild(HowToPlay);
        SettingsPanel = new SettingsPanel();
        menus.AddChild(SettingsPanel);
    }

    private static Control NewLayer(string name, Node.ProcessModeEnum mode)
    {
        var layer = new Control { Name = name, MouseFilter = Control.MouseFilterEnum.Ignore, ProcessMode = mode };
        layer.SetAnchorsAndOffsetsPreset(Control.LayoutPreset.FullRect);
        return layer;
    }

    private void BuildMatchHud(Control layer)
    {
        _status = Ui.Rich(16);
        _status.CustomMinimumSize = new Vector2(520, 0);
        var top = Ui.Panel(_status);
        top.Position = new Vector2(12, 12);
        layer.AddChild(top);

        Card = new UnitCardPanel();
        Card.SetAnchorsPreset(Control.LayoutPreset.BottomLeft);
        Card.Position = new Vector2(12, -190);
        layer.AddChild(Card);

        _log = Ui.Rich(13);
        _log.FitContent = false;
        _log.ScrollFollowing = true;
        _log.ScrollActive = true;
        _log.CustomMinimumSize = new Vector2(360, 220);
        var logPanel = Ui.Panel(_log);
        logPanel.SetAnchorsPreset(Control.LayoutPreset.TopRight);
        logPanel.Position = new Vector2(-390, 12);
        layer.AddChild(logPanel);

        Dice = new DiceTray();
        Dice.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
        Dice.Position = new Vector2(-220, -290);
        layer.AddChild(Dice);

        var actions = new HBoxContainer();
        actions.SetAnchorsPreset(Control.LayoutPreset.BottomRight);
        actions.Position = new Vector2(-190, -60);
        EndButton = Ui.Button("End activation", () => EndActivationPressed?.Invoke());
        actions.AddChild(EndButton);
        layer.AddChild(actions);

        _message = Ui.Label("", 16);
        _message.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
        _message.Position = new Vector2(-300, -50);
        _message.CustomMinimumSize = new Vector2(600, 0);
        _message.HorizontalAlignment = HorizontalAlignment.Center;
        layer.AddChild(_message);

        _bannerText = Ui.Label("", 30);
        _bannerText.AutowrapMode = TextServer.AutowrapMode.Off;
        _bannerText.HorizontalAlignment = HorizontalAlignment.Center;
        _banner = Ui.Panel(_bannerText);
        _banner.SetAnchorsPreset(Control.LayoutPreset.CenterTop);
        _banner.GrowHorizontal = Control.GrowDirection.Both;
        _banner.Visible = false;
        // Display only: let clicks through to the board while it's up.
        _banner.MouseFilter = Control.MouseFilterEnum.Ignore;
        _bannerText.MouseFilter = Control.MouseFilterEnum.Ignore;
        layer.AddChild(_banner);

        Move = new MovePanel();
        Move.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
        Move.Position = new Vector2(-212, -150);
        layer.AddChild(Move);

        Initiative = new InitiativePanel();
        Initiative.SetAnchorsPreset(Control.LayoutPreset.Center);
        Initiative.Position = new Vector2(-180, -140);
        layer.AddChild(Initiative);

        Attack = new AttackPanel();
        Attack.SetAnchorsPreset(Control.LayoutPreset.Center);
        Attack.Position = new Vector2(-200, -130);
        layer.AddChild(Attack);

        // Low on the screen, so the figures you place orders on stay clickable.
        Orders = new OrderTray();
        Orders.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
        Orders.Position = new Vector2(-242, -275);
        layer.AddChild(Orders);
    }

    public void SetMessage(string text) => _message.Text = text;

    /// <summary>A large centered line near the top of the screen, such as whose turn it is.</summary>
    public void ShowBanner(string text)
    {
        _bannerText.Text = text;
        _banner.Visible = true;
        var size = _banner.GetCombinedMinimumSize();
        _banner.OffsetLeft = -size.X / 2;
        _banner.OffsetRight = size.X / 2;
        _banner.OffsetTop = 150;
        _banner.OffsetBottom = 150 + size.Y;
    }

    public void HideBanner() => _banner.Visible = false;

    public void Log(string bbcode) => _log.AppendText(bbcode + "\n");

    public void ClearLog() => _log.Clear();

    /// <summary>
    /// Round, whose turn it is, and every player's order markers as the human can see them. With
    /// <paramref name="othersDrafting"/> (behind the draft screen) the other players' rows say only "drafting".
    /// </summary>
    public void UpdateStatus(GameState s, PlayerId human, bool othersDrafting = false)
    {
        var view = PlayerView.For(s, human);
        var sb = new StringBuilder();
        if (s.Phase == Phase.GameOver) sb.Append("[b]Game over[/b]");
        else sb.Append($"[b]Round {s.Round} of {Constants.MaxRounds}[/b]   ");
        if (s.Phase == Phase.AssignOrders) sb.Append("Assigning orders");
        else if (s.Phase == Phase.Turns && s.Current is not null)
        {
            var who = s.ActivePlayer == human ? "Your turn" : $"Player {s.ActivePlayer.Index + 1}'s turn";
            sb.Append($"{who}: Order {Numeral(s.ActiveOrderIndex)}, {s.Cards[s.Units[s.Current.UnitId].CardId].Name}");
        }
        sb.Append('\n');
        foreach (var slot in s.Players)
        {
            var color = Ui.Hex(VisualCatalog.PlayerColor(slot.Id.Index));
            string name = slot.Id == human ? "You" : $"Player {slot.Id.Index + 1} (AI)";
            sb.Append($"[color=#{color}]■[/color] {name}: ");
            if (othersDrafting && slot.Id != human) { sb.Append("[i]drafting[/i]\n"); continue; }
            if (s.IsEliminated(slot.Id)) { sb.Append("[i]eliminated[/i]\n"); continue; }
            if (s.Phase == Phase.GameOver) { }
            else if (view.Orders.TryGetValue(slot.Id, out var orders))
            {
                for (int k = 0; k < orders.Length; k++)
                {
                    string label = orders[k] == PlayerView.Hidden ? "?" : ShortName(s, orders[k]);
                    sb.Append($"[{Numeral(k)}: {label}] ");
                }
            }
            else sb.Append("[i]choosing orders[/i]");
            sb.Append($"  Life {s.RemainingLife(slot.Id)}\n");
        }
        _status.Text = sb.ToString();
    }

    public static string Numeral(int index) => index switch { 0 => "I", 1 => "II", 2 => "III", _ => (index + 1).ToString() };

    public static string ShortName(GameState s, string unitId) =>
        s.Units.TryGetValue(unitId, out var u) ? s.Cards[u.CardId].Name.Split(' ')[^1] : unitId;
}
