using System;
using System.Globalization;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// Master volume, mute and game speed. Changes take effect at once; <b>Back</b> (or Esc) saves them and raises
/// <see cref="Closed"/>.
/// </summary>
public partial class SettingsPanel : Control
{
    public event Action? Closed;

    private HSlider _volume = null!;
    private Label _volumeValue = null!;
    private Button _mute = null!;
    private HSlider _speed = null!;
    private Label _speedValue = null!;
    private Label _speedNote = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(460, 0) };
        box.AddThemeConstantOverride("separation", 12);
        box.AddChild(Ui.Heading("Settings"));

        var grid = new GridContainer { Columns = 3 };
        grid.AddThemeConstantOverride("h_separation", 14);
        grid.AddThemeConstantOverride("v_separation", 12);

        _volume = Slider(0, 1, 0.05);
        _volume.ValueChanged += v => { Settings.MasterVolume = (float)v; Refresh(); };
        // A click when the slider is let go, so you hear the new level.
        _volume.DragEnded += _ => SoundBank.Play(Sfx.Click);
        _volumeValue = Value();
        grid.AddChild(Caption("Master volume"));
        grid.AddChild(_volume);
        grid.AddChild(_volumeValue);

        // A toggle button rather than a check box, so its state reads clearly in the theme (gold border when muted).
        _mute = Ui.Button("", () => { });
        _mute.ToggleMode = true;
        _mute.Toggled += on => { Settings.Muted = on; Refresh(); };
        grid.AddChild(Caption("Sound"));
        grid.AddChild(_mute);
        grid.AddChild(new Control());

        _speed = Slider(Settings.MinSpeed, Settings.MaxSpeed, 0.25);
        _speed.ValueChanged += v => { Settings.GameSpeed = (float)v; Refresh(); };
        _speedValue = Value();
        grid.AddChild(Caption("Game speed"));
        grid.AddChild(_speed);
        grid.AddChild(_speedValue);
        box.AddChild(grid);

        _speedNote = Ui.Label("", 13);
        box.AddChild(_speedNote);

        var back = Ui.Button("Back", Close);
        back.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        box.AddChild(back);
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) { Load(); back.GrabFocus(); } };
        Visible = false;
    }

    /// <summary>Saves the settings and raises <see cref="Closed"/>.</summary>
    public void Close()
    {
        Settings.Save();
        Closed?.Invoke();
    }

    private void Load()
    {
        _volume.SetValueNoSignal(Settings.MasterVolume);
        _mute.SetPressedNoSignal(Settings.Muted);
        _speed.SetValueNoSignal(Settings.SavedGameSpeed);
        Refresh();
    }

    private void Refresh()
    {
        _volumeValue.Text = $"{Mathf.RoundToInt(Settings.MasterVolume * 100)}%";
        _mute.Text = Settings.Muted ? "Muted" : "Sound on";
        _speedValue.Text = "×" + Settings.SavedGameSpeed.ToString("0.00", CultureInfo.InvariantCulture);
        bool overridden = !Mathf.IsEqualApprox(Settings.GameSpeed, Settings.SavedGameSpeed);
        _speedNote.Text = overridden
            ? $"This run uses --speed={Settings.GameSpeed.ToString(CultureInfo.InvariantCulture)} until you move the slider."
            : "Game speed sets how fast dice, moves and banners play out.";
    }

    private static HSlider Slider(double min, double max, double step) => new()
    {
        MinValue = min, MaxValue = max, Step = step,
        CustomMinimumSize = new Vector2(220, 24),
        SizeFlagsVertical = SizeFlags.ShrinkCenter,
    };

    private static Label Caption(string text)
    {
        var l = Ui.Label(text, 16);
        l.AutowrapMode = TextServer.AutowrapMode.Off;
        return l;
    }

    private static Label Value()
    {
        var l = Caption("");
        l.CustomMinimumSize = new Vector2(56, 0);
        return l;
    }
}
