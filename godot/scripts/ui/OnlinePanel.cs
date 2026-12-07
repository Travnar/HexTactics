using System;
using Godot;
using Tactics.Net;

namespace Tactics.Game.UI;

/// <summary>
/// Play online: your name, then host a game on a port or join one at an address. GameController does the hosting and
/// joining, and shows here what went wrong (a port in use, a host that refused).
/// </summary>
public partial class OnlinePanel : Control
{
    public event Action<string, int>? HostPressed;
    public event Action<string, string, int>? JoinPressed;
    public event Action? BackPressed;

    private LineEdit _name = null!, _address = null!, _password = null!;
    private SpinBox _hostPort = null!, _joinPort = null!;
    private Label _status = null!;
    private Button _host = null!, _join = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(620, 0) };
        box.AddThemeConstantOverride("separation", 12);
        box.AddChild(Ui.Heading("Play online"));

        var nameRow = Row();
        nameRow.AddChild(Caption("Your name"));
        _name = new LineEdit { Text = Settings.PlayerName, PlaceholderText = "Enter a name", MaxLength = 24, CustomMinimumSize = new Vector2(280, 0) };
        _name.TextChanged += t => Settings.PlayerName = t.Trim();
        nameRow.AddChild(_name);
        box.AddChild(nameRow);

        // One box for both: the password a hosted room asks for, or the one to join with. Not saved.
        var passwordRow = Row();
        passwordRow.AddChild(Caption("Room password"));
        _password = new LineEdit { PlaceholderText = "Optional: leave empty to let anyone join", MaxLength = 32, CustomMinimumSize = new Vector2(360, 0) };
        passwordRow.AddChild(_password);
        box.AddChild(passwordRow);

        var hostRow = Row();
        _host = Ui.Button("Host a game", () => HostPressed?.Invoke(_name.Text.Trim(), (int)_hostPort.Value));
        _host.CustomMinimumSize = new Vector2(200, 40);
        hostRow.AddChild(_host);
        hostRow.AddChild(Caption("port"));
        _hostPort = Port();
        hostRow.AddChild(_hostPort);
        box.AddChild(hostRow);

        var joinRow = Row();
        joinRow.AddChild(Caption("Join a game:  address"));
        _address = new LineEdit { PlaceholderText = "192.168.1.20", CustomMinimumSize = new Vector2(200, 0) };
        _address.TextSubmitted += _ => Join();
        joinRow.AddChild(_address);
        joinRow.AddChild(Caption("port"));
        _joinPort = Port();
        joinRow.AddChild(_joinPort);
        _join = Ui.Button("Join", Join);
        _join.CustomMinimumSize = new Vector2(100, 40);
        joinRow.AddChild(_join);
        box.AddChild(joinRow);

        _status = Ui.Label("", 15);
        _status.Visible = false;
        box.AddChild(_status);

        var footer = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        footer.AddChild(Ui.Button("Back", () => BackPressed?.Invoke()));
        box.AddChild(footer);

        Ui.FillCentered(this, Ui.Panel(box), dim: false);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) (_name.Text.Length == 0 ? (Control)_name : _host).GrabFocus(); };
        Visible = false;
    }

    /// <summary>Esc: the same as Back.</summary>
    public void Back() => BackPressed?.Invoke();

    /// <summary>Shows a line under the buttons: an error in red, or progress ("Connecting to ...") in the usual color.</summary>
    public void ShowStatus(string? text, bool error = false)
    {
        _status.Text = text ?? "";
        _status.Visible = !string.IsNullOrEmpty(text);
        if (error) _status.AddThemeColorOverride("font_color", UiTheme.Problem);
        else _status.RemoveThemeColorOverride("font_color");
    }

    /// <summary>While connecting, Host and Join wait; Back cancels.</summary>
    public void SetBusy(bool busy)
    {
        _host.Disabled = busy;
        _join.Disabled = busy;
    }

    /// <summary>Fills the name without saving it (for dev options).</summary>
    public void SetPlayerName(string name) => _name.Text = name;

    /// <summary>The room password typed in, to host or join with; empty for none.</summary>
    public string Password => _password.Text.Trim();

    /// <summary>Fills the room password (for dev options).</summary>
    public void SetPassword(string password) => _password.Text = password;

    /// <summary>Fills the join address (for dev options).</summary>
    public void SetAddress(string address) => _address.Text = address;

    private void Join() => JoinPressed?.Invoke(_name.Text.Trim(), _address.Text.Trim(), (int)_joinPort.Value);

    private static HBoxContainer Row()
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 10);
        return row;
    }

    private static Label Caption(string text)
    {
        var l = Ui.Label(text, 15);
        l.AutowrapMode = TextServer.AutowrapMode.Off;
        l.VerticalAlignment = VerticalAlignment.Center;
        return l;
    }

    private static SpinBox Port() => new()
    {
        MinValue = 1, MaxValue = 65535, Step = 1, Value = Protocol.DefaultPort, Rounded = true,
        CustomMinimumSize = new Vector2(110, 0), SelectAllOnFocus = true,
    };
}
