using System;
using System.Collections.Generic;
using Godot;

namespace Tactics.Game;

public enum Sfx { Click, Step, Dice, Hit, Block, Destroy, TurnStart, Victory, Defeat }

/// <summary>
/// The game's sound effects, synthesized once at startup (no asset files) into 16-bit mono 22050 Hz
/// <see cref="AudioStreamWav"/>s and played through a pool of <see cref="PoolSize"/> players.
/// <para>
/// Volume and mute have one mechanism: <see cref="Settings"/> sets the Master bus, and every player here plays on
/// Master at 0 dB, so the slider and mute act live, even on a sound already playing.
/// </para>
/// <para>Headless runs play nothing (see <see cref="_silent"/>).</para>
/// <para>
/// The pool keeps running while the game is paused, so menu buttons still click. Every other sound is triggered by
/// match playback (timers and tweens that stop while paused), so nothing else plays during a pause.
/// </para>
/// </summary>
public static class SoundBank
{
    public const int MixRate = 22050;
    private const int PoolSize = 8;

    private static readonly Dictionary<Sfx, AudioStreamWav> Streams = new();
    private static readonly List<AudioStreamPlayer> Pool = new();
    private static int _next;
    /// <summary>
    /// Headless runs (the smoke test), and any run on Godot's dummy audio driver, can't be heard, and a sound still
    /// playing when the run quits is reported as leaked at exit. So they play nothing.
    /// </summary>
    private static bool _silent;

    /// <summary>Synthesizes every sound (once) and adds the player pool under <paramref name="parent"/>.</summary>
    public static void Init(Node parent)
    {
        if (Streams.Count == 0)
            foreach (Sfx s in Enum.GetValues<Sfx>())
                Streams[s] = ToStream(Synthesize(s));
        Pool.Clear();
        _next = 0;
        _silent = DisplayServer.GetName() == "headless" || AudioServer.GetDriverName() == "Dummy";
        var host = new Node { Name = "SoundBank", ProcessMode = Node.ProcessModeEnum.Always };
        // Static references would outlive the engine and be reported as leaks at exit, so let go of everything here.
        host.TreeExiting += Release;
        parent.AddChild(host);
        for (int i = 0; i < PoolSize; i++)
        {
            var player = new AudioStreamPlayer { Name = $"Sfx{i}", Bus = "Master" };
            host.AddChild(player);
            Pool.Add(player);
        }
    }

    private static void Release()
    {
        foreach (var player in Pool)
            if (GodotObject.IsInstanceValid(player)) { player.Stop(); player.Stream = null; }
        Pool.Clear();
        foreach (var stream in Streams.Values) stream.Dispose();
        Streams.Clear();
    }

    /// <summary>Plays a sound on the next free player (or the one that started longest ago). Never throws.</summary>
    public static void Play(Sfx sfx)
    {
        if (_silent || Pool.Count == 0 || !Streams.TryGetValue(sfx, out var stream)) return;
        try
        {
            AudioStreamPlayer? player = null;
            for (int i = 0; i < Pool.Count && player is null; i++)
            {
                var p = Pool[(_next + i) % Pool.Count];
                if (GodotObject.IsInstanceValid(p) && !p.Playing) player = p;
            }
            player ??= Pool[_next % Pool.Count];
            _next = (Pool.IndexOf(player) + 1) % Pool.Count;
            if (!GodotObject.IsInstanceValid(player) || !player.IsInsideTree()) return;
            player.Stream = stream;
            player.Play();
        }
        catch (Exception e)
        {
            GD.PrintErr($"Could not play {sfx}: {e.Message}");
        }
    }

    /// <summary>The --dump-sfx dev option: writes every sound to <paramref name="dir"/> as a .wav file.</summary>
    public static void Dump(string dir)
    {
        var err = DirAccess.MakeDirRecursiveAbsolute(dir);
        if (err != Error.Ok && err != Error.AlreadyExists) { GD.PrintErr($"Could not create {dir}: {err}"); return; }
        foreach (Sfx s in Enum.GetValues<Sfx>())
        {
            var stream = Streams.TryGetValue(s, out var made) ? made : ToStream(Synthesize(s));
            string path = System.IO.Path.Combine(dir, s + ".wav").Replace('\\', '/');
            err = stream.SaveToWav(path);
            if (err != Error.Ok) GD.PrintErr($"Could not save {path}: {err}");
            else GD.Print($"Wrote {path}");
        }
    }

    // ---------- synthesis ----------

    /// <summary>The peak every sound is normalized to. The click, heard most often, is a little softer.</summary>
    private const float Peak = 0.5f, ClickPeak = 0.35f;

    private static float[] Synthesize(Sfx s)
    {
        float[] buf = s switch
        {
            Sfx.Click => Click(),
            Sfx.Step => Step(),
            Sfx.Dice => Dice(),
            Sfx.Hit => Hit(),
            Sfx.Block => Block(),
            Sfx.Destroy => Destroy(),
            Sfx.TurnStart => TurnStart(),
            Sfx.Victory => Phrase(new[] { 523.25f, 659.25f, 783.99f, 1046.5f }, 0.13f, 0.95f),
            Sfx.Defeat => Phrase(new[] { 392.00f, 311.13f, 261.63f }, 0.2f, 1.0f),
            _ => new float[1],
        };
        Fade(buf, 0.004f, 0.02f);
        Normalize(buf, s == Sfx.Click ? ClickPeak : Peak);
        return buf;
    }

    private static int Samples(float seconds) => (int)(seconds * MixRate);

    /// <summary>A short soft sine blip with a falling pitch.</summary>
    private static float[] Click()
    {
        var b = new float[Samples(0.05f)];
        double phase = 0;
        for (int i = 0; i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            phase += 2 * Math.PI * (1400 - 4000 * t) / MixRate;
            b[i] = (float)Math.Sin(phase) * MathF.Exp(-t * 70);
        }
        return b;
    }

    /// <summary>A soft footfall: a low sine thud and a little muffled noise, with a light tap on top.</summary>
    private static float[] Step()
    {
        var rng = new Random(101);
        var b = new float[Samples(0.11f)];
        double phase = 0;
        float lp = 0;
        for (int i = 0; i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            phase += 2 * Math.PI * (170 - 500 * t) / MixRate;
            lp += 0.12f * ((float)(rng.NextDouble() * 2 - 1) - lp);
            b[i] = (float)Math.Sin(phase) * MathF.Exp(-t * 45) + 0.8f * lp * MathF.Exp(-t * 60);
        }
        AddTransient(b, 1200f, 0.35f);
        return b;
    }

    /// <summary>A die rattling: three quick band-limited noise clacks with a woody ring.</summary>
    private static float[] Dice()
    {
        var rng = new Random(202);
        var b = new float[Samples(0.16f)];
        float[] onsets = { 0f, 0.04f, 0.085f };
        float[] gains = { 1f, 0.7f, 0.5f };
        for (int k = 0; k < onsets.Length; k++)
        {
            int start = Samples(onsets[k]);
            float lp = 0, prev = 0;
            float ring = 1100 + 250 * k;
            for (int i = start; i < b.Length; i++)
            {
                float t = (i - start) / (float)MixRate;
                float env = MathF.Exp(-t * 110) * gains[k];
                if (env < 0.001f) break;
                lp += 0.45f * ((float)(rng.NextDouble() * 2 - 1) - lp);
                float band = lp - prev; // a crude high-pass of the low-passed noise: a band of noise
                prev = lp;
                b[i] += env * (1.4f * band + 0.5f * MathF.Sin(2 * MathF.PI * ring * t));
            }
        }
        return b;
    }

    /// <summary>A low thump: a falling sine with a burst of muffled noise, with a sharp knock on top.</summary>
    private static float[] Hit()
    {
        var rng = new Random(303);
        var b = new float[Samples(0.26f)];
        double phase = 0;
        float lp = 0;
        for (int i = 0; i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            phase += 2 * Math.PI * (130 * MathF.Exp(-t * 6) + 45) / MixRate;
            lp += 0.2f * ((float)(rng.NextDouble() * 2 - 1) - lp);
            b[i] = (float)Math.Sin(phase) * MathF.Exp(-t * 14) + 0.9f * lp * MathF.Exp(-t * 35);
        }
        AddTransient(b, 1000f, 0.5f);
        return b;
    }

    /// <summary>A shield tink: a few soft inharmonic partials ringing down.</summary>
    private static float[] Block()
    {
        var b = new float[Samples(0.24f)];
        for (int i = 0; i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            b[i] = MathF.Sin(2 * MathF.PI * 740 * t) * MathF.Exp(-t * 16)
                 + 0.35f * MathF.Sin(2 * MathF.PI * 1863 * t) * MathF.Exp(-t * 28)
                 + 0.15f * MathF.Sin(2 * MathF.PI * 2960 * t) * MathF.Exp(-t * 40);
        }
        return b;
    }

    /// <summary>A collapse: a falling low tone under a rumble of muffled noise, with a crack at the start.</summary>
    private static float[] Destroy()
    {
        var rng = new Random(404);
        var b = new float[Samples(0.38f)];
        double phase = 0;
        float lp = 0;
        for (int i = 0; i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            phase += 2 * Math.PI * (110 - 160 * t) / MixRate;
            lp += 0.08f * ((float)(rng.NextDouble() * 2 - 1) - lp);
            float swell = MathF.Min(1, t / 0.03f) * MathF.Exp(-t * 8);
            b[i] = swell * (0.8f * (float)Math.Sin(phase) + 2.2f * lp);
        }
        AddTransient(b, 900f, 0.5f);
        return b;
    }

    /// <summary>
    /// A short click at <paramref name="freq"/> over the first ~20 ms. The low sounds (Step, Hit, Destroy) sit at about
    /// 45 to 175 Hz, which laptop speakers barely reproduce; this upper transient lets them still be heard there.
    /// </summary>
    private static void AddTransient(float[] b, float freq, float gain)
    {
        int n = Math.Min(Samples(0.02f), b.Length);
        for (int i = 0; i < n; i++)
        {
            float t = i / (float)MixRate;
            b[i] += gain * MathF.Sin(2 * MathF.PI * freq * t) * MathF.Exp(-t * 250);
        }
    }

    /// <summary>A soft two-note chime, rising a fifth.</summary>
    private static float[] TurnStart()
    {
        var b = new float[Samples(0.34f)];
        AddNote(b, 587.33f, 0f, 0.2f, 0.8f);
        AddNote(b, 880.00f, 0.1f, 0.24f, 0.8f);
        return b;
    }

    /// <summary>Notes played one after another, <paramref name="gap"/> seconds apart, the last ringing to the end.</summary>
    private static float[] Phrase(float[] notes, float gap, float length)
    {
        var b = new float[Samples(length)];
        for (int n = 0; n < notes.Length; n++)
        {
            float start = n * gap;
            bool last = n == notes.Length - 1;
            AddNote(b, notes[n], start, last ? length - start : gap * 2.2f, 1f);
        }
        return b;
    }

    /// <summary>A bell-ish note (sine with a soft octave) with a quick attack and an exponential decay.</summary>
    private static void AddNote(float[] b, float freq, float start, float length, float gain)
    {
        int s0 = Samples(start), n = Samples(length);
        float decay = 4.5f / length;
        for (int i = 0; i < n && s0 + i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            float env = gain * MathF.Min(1, t / 0.008f) * MathF.Exp(-t * decay);
            // a short fade at the end of the note so its tail never cuts off
            env *= MathF.Min(1, (n - i) / (float)Samples(0.015f));
            b[s0 + i] += env * (MathF.Sin(2 * MathF.PI * freq * t) + 0.25f * MathF.Sin(4 * MathF.PI * freq * t));
        }
    }

    /// <summary>Linear fade-in and fade-out, so no sound starts or stops with a click.</summary>
    private static void Fade(float[] b, float inSeconds, float outSeconds)
    {
        int fin = Math.Min(Samples(inSeconds), b.Length), fout = Math.Min(Samples(outSeconds), b.Length);
        for (int i = 0; i < fin; i++) b[i] *= i / (float)fin;
        for (int i = 0; i < fout; i++) b[b.Length - 1 - i] *= i / (float)fout;
    }

    private static void Normalize(float[] b, float peak)
    {
        float max = 0;
        foreach (var x in b) max = MathF.Max(max, MathF.Abs(x));
        if (max <= 0) return;
        float k = peak / max;
        for (int i = 0; i < b.Length; i++) b[i] *= k;
    }

    private static AudioStreamWav ToStream(float[] samples)
    {
        var data = new byte[samples.Length * 2];
        for (int i = 0; i < samples.Length; i++)
        {
            short v = (short)Math.Clamp((int)MathF.Round(samples[i] * short.MaxValue), short.MinValue, short.MaxValue);
            data[2 * i] = (byte)(v & 0xff);
            data[2 * i + 1] = (byte)((v >> 8) & 0xff);
        }
        return new AudioStreamWav
        {
            Format = AudioStreamWav.FormatEnum.Format16Bits,
            MixRate = MixRate,
            Stereo = false,
            Data = data,
        };
    }
}
