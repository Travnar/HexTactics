using System;
using Godot;

namespace Tactics.Game;

/// <summary>
/// Player settings, kept in <c>user://settings.cfg</c>: master volume, mute, game speed and the name used online. The --speed dev option
/// overrides <see cref="GameSpeed"/> for the run without being saved.
/// </summary>
public static class Settings
{
    private const string FilePath = "user://settings.cfg";
    private const string Section = "settings";

    public const float MinSpeed = 0.5f, MaxSpeed = 3f;

    private const float DefaultVolume = 0.8f, DefaultSpeed = 1f;
    private static float _volume = DefaultVolume;
    private static float _speed = DefaultSpeed;
    private static float? _speedOverride;

    /// <summary>Master volume, 0 to 1.</summary>
    public static float MasterVolume
    {
        get => _volume;
        set { _volume = Mathf.Clamp(value, 0f, 1f); ApplyAudio(); }
    }

    /// <summary>The name this player goes by online (the Play online screen fills it in); empty until they enter one.</summary>
    public static string PlayerName { get; set; } = "";

    public static bool Muted
    {
        get => _muted;
        set { _muted = value; ApplyAudio(); }
    }
    private static bool _muted;

    /// <summary>
    /// How fast playback runs, 0.5 to 3. <see cref="Pacing"/> divides every wait by it. Reads the --speed override
    /// while one is set; setting it drops the override.
    /// </summary>
    public static float GameSpeed
    {
        get => _speedOverride ?? _speed;
        set { _speed = Mathf.Clamp(value, MinSpeed, MaxSpeed); _speedOverride = null; }
    }

    /// <summary>The saved speed, ignoring any --speed override.</summary>
    public static float SavedGameSpeed => _speed;

    /// <summary>Uses <paramref name="speed"/> for this run only (the --speed dev option). It isn't clamped or saved.</summary>
    public static void OverrideSpeed(float speed) => _speedOverride = Math.Max(0.01f, speed);

    public static void Load()
    {
        var file = new ConfigFile();
        if (file.Load(FilePath) == Error.Ok)
        {
            _volume = Mathf.Clamp(Number(file.GetValue(Section, "master_volume", DefaultVolume), DefaultVolume), 0f, 1f);
            var muted = file.GetValue(Section, "muted", false);
            _muted = muted.VariantType == Variant.Type.Bool && muted.AsBool();
            _speed = Mathf.Clamp(Number(file.GetValue(Section, "game_speed", DefaultSpeed), DefaultSpeed), MinSpeed, MaxSpeed);
            var name = file.GetValue(Section, "player_name", "");
            PlayerName = name.VariantType == Variant.Type.String ? name.AsString().Trim() : "";
        }
        ApplyAudio();
    }

    /// <summary>A saved number, or <paramref name="fallback"/> if it isn't a finite number (hand-edited or damaged file).</summary>
    private static float Number(Variant v, float fallback)
    {
        if (v.VariantType is not (Variant.Type.Float or Variant.Type.Int)) return fallback;
        float f = (float)v.AsDouble();
        return float.IsFinite(f) ? f : fallback;
    }

    public static void Save()
    {
        var file = new ConfigFile();
        file.SetValue(Section, "master_volume", _volume);
        file.SetValue(Section, "muted", _muted);
        file.SetValue(Section, "game_speed", _speed);
        file.SetValue(Section, "player_name", PlayerName);
        var err = file.Save(FilePath);
        if (err != Error.Ok) GD.PrintErr($"Could not save settings: {err}");
    }

    /// <summary>
    /// Sets the master bus from the volume and mute settings, so every sound follows them at once. This is the only
    /// volume control: <see cref="SoundBank"/> plays everything on Master at 0 dB.
    /// </summary>
    private static void ApplyAudio()
    {
        int master = AudioServer.GetBusIndex("Master");
        if (master < 0) return;
        AudioServer.SetBusVolumeDb(master, Mathf.LinearToDb(Math.Max(_volume, 0.0001f)));
        AudioServer.SetBusMute(master, _muted || _volume <= 0f);
    }
}
