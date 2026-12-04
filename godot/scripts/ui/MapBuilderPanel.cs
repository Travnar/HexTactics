using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The map builder's screen: the brush palette on the left, the top bar (New, Load, the map's name, Save, Test play,
/// Back) and the live problem list on the right, plus the prompts (new map size, the map list, confirmations) that open
/// over the board. Only shows and raises events; <see cref="MapBuilder"/> does the editing.
/// </summary>
public partial class MapBuilderPanel : Control
{
    public event Action<Brush>? BrushPicked;
    public event Action<int, int>? NewRequested;
    public event Action<MapEntry>? LoadRequested;
    /// <summary>The Load button: the builder answers with <see cref="OpenLoad"/>.</summary>
    public event Action? LoadPressed;
    /// <summary>The New button: the builder answers with <see cref="OpenNew"/>.</summary>
    public event Action? NewPressed;
    public event Action? SaveRequested;
    public event Action? TestPlayRequested;
    public event Action? BackRequested;
    public event Action<string>? NameChanged;

    private const int DefaultNewSize = 12;

    private readonly Dictionary<Brush, Button> _brushButtons = new();
    private LineEdit _name = null!;
    private Button _save = null!, _testPlay = null!;
    private Label _title = null!, _hint = null!, _message = null!;
    private RichTextLabel _problems = null!;
    private Control _prompt = null!;
    private VBoxContainer _promptBox = null!;
    private Action? _promptOk;

    /// <summary>The name typed in the top bar, trimmed.</summary>
    public string MapName
    {
        get => _name.Text.Trim();
        set => _name.Text = value;
    }

    public bool PromptOpen => _prompt.Visible;

    public override void _Ready()
    {
        SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;
        AddChild(BuildPalette());
        AddChild(BuildTopBar());
        AddChild(BuildProblems());

        _prompt = new Control { Visible = false };
        _promptBox = new VBoxContainer { CustomMinimumSize = new Vector2(420, 0) };
        _promptBox.AddThemeConstantOverride("separation", 10);
        Ui.FillCentered(_prompt, Ui.Panel(_promptBox), dim: true);
        AddChild(_prompt);
    }

    private Control BuildPalette()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(220, 0) };
        box.AddThemeConstantOverride("separation", 6);
        _title = Ui.Heading("Map builder", 22);
        box.AddChild(_title);
        var group = new ButtonGroup();
        string? section = null;
        GridContainer? grid = null;
        foreach (var brush in Brush.All)
        {
            if (brush.Group != section)
            {
                section = brush.Group;
                var label = Ui.Label(section, 13);
                label.AddThemeColorOverride("font_color", UiTheme.Accent);
                box.AddChild(label);
                grid = new GridContainer { Columns = 2 };
                grid.AddThemeConstantOverride("h_separation", 6);
                grid.AddThemeConstantOverride("v_separation", 6);
                box.AddChild(grid);
            }
            var b = Ui.Button(brush.Label, () => BrushPicked?.Invoke(brush));
            b.ToggleMode = true;
            b.ButtonGroup = group;
            b.CustomMinimumSize = new Vector2(104, 30);
            b.AddThemeFontSizeOverride("font_size", 14);
            if (brush.Zone is int zone) b.AddThemeColorOverride("font_color", VisualCatalog.PlayerColor(zone));
            b.TooltipText = brush.Hint;
            grid!.AddChild(b);
            _brushButtons[brush] = b;
        }
        _hint = Ui.Label("", 13);
        _hint.CustomMinimumSize = new Vector2(220, 0);
        box.AddChild(_hint);
        var keys = Ui.Label("Ctrl+Z undoes. Right-drag orbits, middle-drag or WASD pans, the wheel zooms.", 12);
        keys.CustomMinimumSize = new Vector2(220, 0);
        keys.AddThemeColorOverride("font_color", UiTheme.DisabledTextColor);
        box.AddChild(keys);
        var panel = Ui.Panel(box);
        panel.Position = new Vector2(12, 12);
        return panel;
    }

    private Control BuildTopBar()
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 8);
        row.AddChild(Small(Ui.Button("New", () => NewPressed?.Invoke())));
        row.AddChild(Small(Ui.Button("Load", () => LoadPressed?.Invoke())));
        row.AddChild(new VSeparator());
        row.AddChild(OneLine("Name"));
        _name = new LineEdit { CustomMinimumSize = new Vector2(220, 0), MaxLength = 60, PlaceholderText = "Map name" };
        _name.TextChanged += text => NameChanged?.Invoke(text.Trim());
        _name.TextSubmitted += _ => _name.ReleaseFocus();
        row.AddChild(_name);
        _save = Small(Ui.Button("Save", () => SaveRequested?.Invoke()));
        row.AddChild(_save);
        _testPlay = Small(Ui.Button("Test play", () => TestPlayRequested?.Invoke()));
        row.AddChild(_testPlay);
        row.AddChild(new VSeparator());
        row.AddChild(Small(Ui.Button("Back", () => BackRequested?.Invoke())));

        var box = new VBoxContainer();
        box.AddThemeConstantOverride("separation", 4);
        box.AddChild(row);
        _message = Ui.Label("", 14);
        _message.HorizontalAlignment = HorizontalAlignment.Center;
        _message.Visible = false;
        box.AddChild(_message);

        var panel = Ui.Panel(box);
        var top = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        top.SetAnchorsAndOffsetsPreset(LayoutPreset.TopWide);
        top.OffsetTop = 12;
        top.AddChild(panel);
        return top;
    }

    private static Button Small(Button b)
    {
        b.CustomMinimumSize = new Vector2(92, 34);
        return b;
    }

    private Control BuildProblems()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(300, 0) };
        box.AddThemeConstantOverride("separation", 6);
        box.AddChild(Ui.Heading("Problems", 20));
        _problems = Ui.Rich(14);
        _problems.CustomMinimumSize = new Vector2(300, 0);
        box.AddChild(_problems);
        var panel = Ui.Panel(box);
        panel.SetAnchorsPreset(LayoutPreset.TopRight);
        panel.GrowHorizontal = GrowDirection.Begin;
        panel.OffsetRight = -12;
        panel.OffsetTop = 12;
        return panel;
    }

    /// <summary>Shows the brush as picked and its hint (also when picked by the builder, not a click).</summary>
    public void ShowBrush(Brush brush)
    {
        // Without a signal the button group doesn't release the others, so set every button.
        foreach (var (each, button) in _brushButtons) button.SetPressedNoSignal(each == brush);
        _hint.Text = brush.Hint;
    }

    /// <summary>The live problem list; Save and Test play are only enabled when it is empty. A '*' marks unsaved changes.</summary>
    public void ShowProblems(IReadOnlyList<string> problems, bool unsaved)
    {
        _title.Text = unsaved ? "Map builder *" : "Map builder";
        _title.TooltipText = unsaved ? "Unsaved changes" : "";
        _title.MouseFilter = MouseFilterEnum.Pass;
        _save.Disabled = problems.Count > 0;
        _testPlay.Disabled = problems.Count > 0;
        string tip = problems.Count > 0 ? "Fix the problems on the right first." : "";
        _save.TooltipText = tip;
        _testPlay.TooltipText = tip;
        if (problems.Count == 0)
        {
            _problems.Text = $"[color=#{Ui.Hex(UiTheme.Good)}]None. The map can be saved and played.[/color]";
            return;
        }
        var lines = new List<string>();
        foreach (var p in problems) lines.Add($"[color=#{Ui.Hex(UiTheme.Problem)}]• {p}[/color]");
        _problems.Text = string.Join("\n", lines);
    }

    /// <summary>A line under the top bar: what a save did, or why something was refused (<paramref name="error"/>). Empty hides it.</summary>
    public void SetMessage(string text, bool error = false)
    {
        _message.Text = text;
        _message.Visible = text.Length > 0;
        _message.AddThemeColorOverride("font_color", error ? UiTheme.Problem : UiTheme.TextColor);
    }

    /// <summary>Asks for the new map's width and height (<see cref="EditableMap.MinNewSize"/> to <see cref="MapValidator.MaxSize"/>).</summary>
    public void OpenNew(bool unsaved)
    {
        var width = SizeBox();
        var height = SizeBox();
        var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 10);
        row.AddChild(OneLine("Width"));
        row.AddChild(width);
        row.AddChild(OneLine("Height"));
        row.AddChild(height);
        OpenPrompt("New map", $"A flat field of grass. Width and height can be {EditableMap.MinNewSize} to {MapValidator.MaxSize} hexes.",
            unsaved, new Control[] { row }, "Create", () =>
            {
                width.Apply(); // a size typed without Enter
                height.Apply();
                NewRequested?.Invoke((int)width.Value, (int)height.Value);
            });
        width.GetLineEdit().GrabFocus();
    }

    private static Label OneLine(string text)
    {
        var label = Ui.Label(text, 15);
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        label.VerticalAlignment = VerticalAlignment.Center;
        return label;
    }

    private static SpinBox SizeBox() => new()
    {
        MinValue = EditableMap.MinNewSize, MaxValue = MapValidator.MaxSize, Value = DefaultNewSize, Step = 1,
        CustomMinimumSize = new Vector2(90, 0),
    };

    /// <summary>The maps to load: built-in ones load as a copy; broken ones can't be picked and show why.</summary>
    public void OpenLoad(IReadOnlyList<MapEntry> maps, bool unsaved)
    {
        var list = new VBoxContainer();
        list.AddThemeConstantOverride("separation", 4);
        foreach (var map in maps)
        {
            string tag = map.BuiltIn ? "built-in, loads a copy" : "saved";
            var b = Ui.Button(map.Playable ? $"{map.Name}  ·  {tag}" : $"{map.Name}  ·  can't be played", () =>
            {
                ClosePrompt();
                LoadRequested?.Invoke(map);
            });
            b.Alignment = HorizontalAlignment.Left;
            b.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            b.Disabled = !map.Playable;
            b.TooltipText = map.Playable ? (map.BuiltIn ? "" : $"{map.Id}.json") : map.Problem ?? "";
            list.AddChild(b);
        }
        var scroll = new ScrollContainer
        {
            CustomMinimumSize = new Vector2(440, Math.Min(420, 40 * Math.Max(1, maps.Count))),
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled,
        };
        list.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        scroll.AddChild(list);
        OpenPrompt("Load a map", "Built-in maps load as a copy, so they are never changed.", unsaved, new Control[] { scroll }, null, null);
    }

    /// <summary>A yes-or-cancel question; <paramref name="onOk"/> runs if the player presses <paramref name="ok"/>.</summary>
    public void Confirm(string heading, string text, string ok, Action onOk) =>
        OpenPrompt(heading, text, false, Array.Empty<Control>(), ok, onOk);

    private void OpenPrompt(string heading, string text, bool unsaved, Control[] body, string? ok, Action? onOk)
    {
        foreach (var child in _promptBox.GetChildren()) child.QueueFree();
        _promptBox.AddChild(Ui.Heading(heading, 24));
        var line = Ui.Label(text, 15);
        line.HorizontalAlignment = HorizontalAlignment.Center;
        _promptBox.AddChild(line);
        foreach (var c in body) _promptBox.AddChild(c);
        if (unsaved)
        {
            var warn = Ui.Label("Your unsaved changes will be lost.", 14);
            warn.HorizontalAlignment = HorizontalAlignment.Center;
            warn.AddThemeColorOverride("font_color", UiTheme.Warning);
            _promptBox.AddChild(warn);
        }
        var buttons = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        buttons.AddThemeConstantOverride("separation", 12);
        var cancel = Ui.Button("Cancel", () => ClosePrompt());
        buttons.AddChild(cancel);
        _promptOk = onOk;
        if (ok is not null) buttons.AddChild(Ui.Button(ok, PressPromptOk));
        _promptBox.AddChild(buttons);
        _prompt.Visible = true;
        cancel.GrabFocus();
    }

    /// <summary>Presses the open prompt's OK button (Create, Overwrite, Leave...), as a player would.</summary>
    public void PressPromptOk()
    {
        var ok = _promptOk;
        ClosePrompt();
        ok?.Invoke();
    }

    /// <summary>Closes the open prompt, if any, without doing anything. True if one was open.</summary>
    public bool ClosePrompt()
    {
        if (!_prompt.Visible) return false;
        _prompt.Visible = false;
        _promptOk = null;
        return true;
    }
}
