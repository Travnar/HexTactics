using System;
using System.Linq;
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
    public OnlinePanel Online { get; private set; } = null!;
    public LobbyPanel Lobby { get; private set; } = null!;
    public MatchSettingsPanel MatchSetup { get; private set; } = null!;
    public MapBuilderPanel Builder { get; private set; } = null!;
    public GameOverPanel GameOver { get; private set; } = null!;
    /// <summary>Every player's army cards: the others' on the left under the status panel, yours along the bottom-left edge.</summary>
    public CardTable Table { get; private set; } = null!;
    /// <summary>This round's turns in initiative order, inside the status panel.</summary>
    public TurnStrip Turns { get; private set; } = null!;
    public Button EndButton { get; private set; } = null!;

    public event Action? EndActivationPressed;

    private RichTextLabel _status = null!;
    private RichTextLabel _log = null!;
    private Control _logPanel = null!;

    /// <summary>The log panel's lower edge on screen: the large card keeps below it.</summary>
    public float LogBottom => _logPanel.GetGlobalRect().End.Y;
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
        MatchSetup = new MatchSettingsPanel();
        menus.AddChild(MatchSetup);
        Online = new OnlinePanel();
        menus.AddChild(Online);
        Lobby = new LobbyPanel();
        menus.AddChild(Lobby);
        Builder = new MapBuilderPanel { Visible = false };
        menus.AddChild(Builder);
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

    private const float StatusWidth = 300;
    // Where the dice tray, move panel and message line sit with nothing along the bottom-left edge.
    private static readonly Vector2 DiceAt = new(-220, -290), MoveAt = new(-212, -150);
    private const float DiceFoot = 150; // the dice tray's foot, above the screen's bottom edge (clear of the move panel)
    private const float MessageBottom = 22; // the message line's foot, above the screen's bottom edge

    /// <summary>Keeps the dice tray and move panel above your row of cards, and the marker holder and message line beside it.</summary>
    public override void _Process(double delta)
    {
        if (Table is null || !MatchLayer.Visible) return;
        var row = Table.YourRow;
        float lift = row.Visible ? row.Size.Y + 10 : 0;
        // The dice tray stands on its foot, so its table of dice grows upward over the board.
        Dice.Position = Dice.Position with { Y = Dice.GetParentAreaSize().Y - DiceFoot - Dice.PanelHeight - lift };
        Move.Position = Move.Position with { Y = Move.GetParentAreaSize().Y + MoveAt.Y - lift };
        // The marker holder sits beside your row, its foot on the row's.
        float height = Orders.GetParentAreaSize().Y;
        float rowRight = row.Visible ? row.Position.X + row.Size.X + 16 : 12;
        Orders.Position = new Vector2(rowRight, height - 10 - Orders.Panel.Size.Y);
        // The message line keeps its place at the bottom, centered in the room between your row (and the holder) and End activation.
        float width = _message.GetParentAreaSize().X;
        float left = Orders.Visible ? Orders.Position.X + Orders.Panel.Size.X + 16 : row.Visible ? rowRight : 0;
        float right = width - 200;
        float w = Mathf.Max(200, right - left);
        _message.CustomMinimumSize = new Vector2(w, 0);
        _message.Size = new Vector2(w, 0); // shrinks to its lines, which grow upward from the bottom
        _message.Position = new Vector2(left + (right - left - w) / 2, _message.GetParentAreaSize().Y - MessageBottom - _message.Size.Y);
    }

    private void BuildMatchHud(Control layer)
    {
        // The left column: round and turn (with the turn strip), then the other players' cards, which scroll above your row.
        var column = new VBoxContainer { Position = new Vector2(12, 12), MouseFilter = Control.MouseFilterEnum.Ignore };
        column.AddThemeConstantOverride("separation", 8);
        layer.AddChild(column);
        _status = Ui.Rich(16);
        _status.CustomMinimumSize = new Vector2(StatusWidth, 0);
        Turns = new TurnStrip { CustomMinimumSize = new Vector2(StatusWidth, 0) };
        var statusBox = new VBoxContainer();
        statusBox.AddThemeConstantOverride("separation", 6);
        statusBox.AddChild(_status);
        statusBox.AddChild(Turns);
        column.AddChild(Ui.Panel(statusBox));
        Table = new CardTable();
        // Left of the centred dice tray, move, attack and initiative panels (the dice tray reaches furthest left).
        Table.RightLimit = () => layer.GetRect().Size.X / 2 + DiceAt.X - 8;
        column.AddChild(Table);
        var yourRow = Table.YourRow;
        yourRow.SetAnchorsPreset(Control.LayoutPreset.BottomLeft);
        yourRow.GrowVertical = Control.GrowDirection.Begin;
        yourRow.OffsetLeft = yourRow.OffsetRight = 12;
        yourRow.OffsetTop = yourRow.OffsetBottom = -10;
        layer.AddChild(yourRow);

        Card = new UnitCardPanel();
        Card.SetAnchorsPreset(Control.LayoutPreset.BottomRight); // it places itself above End activation, under the log
        Card.TopLimit = () => LogBottom + 8;
        layer.AddChild(Card);

        _log = Ui.Rich(13);
        _log.FitContent = false;
        _log.ScrollFollowing = true;
        _log.ScrollActive = true;
        _log.CustomMinimumSize = new Vector2(360, 220);
        var logPanel = _logPanel = Ui.Panel(_log);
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
        UiTheme.StyleHeading(_bannerText, 28);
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

        // Beside your row of cards (see _Process), so the figures you place orders on stay clickable.
        Orders = new OrderTray();
        layer.AddChild(Orders);
    }

    /// <summary>Adds a screen over everything else (the --open=cards gallery).</summary>
    public void AddOverlay(Control screen) => GetNode<Control>("Root").AddChild(screen);

    public void SetMessage(string text) => _message.Text = text;

    /// <summary>The message line's text.</summary>
    public string MessageText => _message.Text;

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
    /// The round and what is happening: assigning orders, or whose turn it is with the order and unit. Each player's
    /// detail is on the <see cref="Table"/>. <paramref name="whoseTurn"/> gives "Your turn" or "Player 2 (AI)'s turn",
    /// <paramref name="unitName"/> a unit's name as the log writes it.
    /// </summary>
    public void UpdateStatus(GameState s, Func<PlayerId, string> whoseTurn, Func<string, string> unitName)
    {
        RoundLimit = s.Rules.Rounds;
        if (s.Phase == Phase.GameOver) _status.Text = "[b]Game over[/b]";
        else if (s.Phase == Phase.Turns && s.Current is not null)
            ShowTurnStatus(s.Round, $"{whoseTurn(s.ActivePlayer)}: Order {Numeral(s.ActiveOrderIndex)}, {unitName(s.Current.UnitId)}");
        else ShowTurnStatus(s.Round, s.Phase == Phase.AssignOrders ? "Assigning orders" : "");
    }

    /// <summary>The round and a second line, such as a turn that just started in playback (before the state settles).</summary>
    public void ShowTurnStatus(int round, string line) =>
        _status.Text = $"[b]Round {round} of {RoundLimit}[/b]" + (line.Length > 0 ? "\n" + line : "");

    /// <summary>The match's last round, from its rules (set by <see cref="UpdateStatus"/>).</summary>
    public int RoundLimit { get; set; } = Constants.MaxRounds;

    /// <summary>The status panel's text, round and turn (match-script checks).</summary>
    public string StatusText => _status.Text;

    public static string Numeral(int index) => index switch { 0 => "I", 1 => "II", 2 => "III", _ => (index + 1).ToString() };

    /// <summary>The Feint marker's face where room is short (over a figure, on a card): never revealed, it stands for no order.</summary>
    public const string FeintMark = "F";

    /// <summary>An order tray slot's label: I, II and III, then the Feint.</summary>
    public static string MarkerLabel(int slot) => slot >= Constants.OrdersPerRound ? FeintMark : Numeral(slot);

    public static string ShortName(GameState s, string unitId) =>
        s.Units.TryGetValue(unitId, out var u) ? s.Cards[u.CardId].Name.Split(' ')[^1] + CopySuffix(s, u) : unitId;

    /// <summary>
    /// The card name of a unit, with " I", " II"... when its owner fields more than one unit of that (common) card, so the
    /// copies read apart.
    /// </summary>
    public static string UnitCardName(GameState s, Unit u) => s.Cards[u.CardId].Name + CopySuffix(s, u);

    private static string CopySuffix(GameState s, Unit u) =>
        s.Units.Values.Count(o => o.Owner == u.Owner && o.CardId == u.CardId) > 1 ? " " + Numeral(GameSetup.CopyOf(u.Id) - 1) : "";
}
