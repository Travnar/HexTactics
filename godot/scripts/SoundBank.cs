using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Tactics.Game;

public enum Sfx { Click, Step, Dice, Hit, Block, Destroy, TurnStart, Victory, Defeat }

/// <summary>
/// The game's sound effects. The table sounds (pieces, dice, knocks, clicks) are recorded takes from Kenney's CC0 audio
/// packs in <c>assets/free/kenney/audio</c>; each play picks a take at random (never the same one twice running) at a
/// slightly varied pitch, so repeated moves don't sound looped. The three musical cues (turn start, victory, defeat)
/// are synthesized marimba notes, a warm wooden tone. All of it plays through a pool of <see cref="PoolSize"/> players.
/// <para>
/// Volume and mute have one mechanism: <see cref="Settings"/> sets the Master bus, and every player here plays on
/// Master, so the slider and mute act live, even on a sound already playing.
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
    private const int PoolSize = 12;
    private const string Dir = "res://assets/free/kenney/audio/";

    /// <summary>
    /// The recorded takes for each table sound, and how loud it plays (dB) and how far its pitch may wander. The click,
    /// heard most often, is softest; each die plays its own take as it lands, so several dice make a natural clatter.
    /// </summary>
    private static readonly Dictionary<Sfx, (string[] Files, float Db, float Pitch)> Recorded = new()
    {
        [Sfx.Click] = (["click_002", "click_003", "click_004", "click_005"], -9f, 0.06f),
        [Sfx.Step] = (["chip-lay-1", "chip-lay-2", "chip-lay-3"], -4f, 0.08f),
        [Sfx.Dice] = (["die-throw-1", "die-throw-2", "die-throw-3", "die-throw-4"], -5f, 0.05f),
        [Sfx.Hit] = (Takes("impactWood_medium"), -2f, 0.06f),
        [Sfx.Block] = (Takes("impactSoft_medium"), -1f, 0.06f),
        [Sfx.Destroy] = (Takes("impactWood_heavy"), 0f, 0.05f),
    };

    private static string[] Takes(string name) => [.. Enumerable.Range(0, 5).Select(i => $"{name}_{i:000}")];

    private static readonly Dictionary<Sfx, AudioStream[]> Streams = new();
    private static readonly Dictionary<Sfx, int> LastTake = new();
    private static readonly List<AudioStreamPlayer> Pool = new();
    private static readonly Random Rng = new();
    private static int _next;
    /// <summary>
    /// Headless runs (the smoke test), and any run on Godot's dummy audio driver, can't be heard, and a sound still
    /// playing when the run quits is reported as leaked at exit. So they play nothing.
    /// </summary>
    private static bool _silent;

    /// <summary>Loads or synthesizes every sound (once) and adds the player pool under <paramref name="parent"/>.</summary>
    public static void Init(Node parent)
    {
        if (Streams.Count == 0)
            foreach (Sfx s in Enum.GetValues<Sfx>())
                Streams[s] = Load(s);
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

    /// <summary>A recorded sound's takes (any that fail to load are reported and skipped), or the synthesized one.</summary>
    private static AudioStream[] Load(Sfx s)
    {
        if (!Recorded.TryGetValue(s, out var r)) return [ToStream(Synthesize(s))];
        var takes = new List<AudioStream>();
        foreach (var f in r.Files)
        {
            var stream = ResourceLoader.Exists(Dir + f + ".ogg") ? GD.Load<AudioStream>(Dir + f + ".ogg") : null;
            if (stream is null) GD.PrintErr($"Missing sound {Dir}{f}.ogg");
            else takes.Add(stream);
        }
        return [.. takes];
    }

    private static void Release()
    {
        foreach (var player in Pool)
            if (GodotObject.IsInstanceValid(player)) { player.Stop(); player.Stream = null; }
        Pool.Clear();
        foreach (var takes in Streams.Values)
            foreach (var stream in takes)
                if (stream is AudioStreamWav) stream.Dispose(); // loaded resources belong to Godot's cache
        Streams.Clear();
    }

    /// <summary>Plays a sound on the next free player (or the one that started longest ago). Never throws.</summary>
    public static void Play(Sfx sfx)
    {
        if (_silent || Pool.Count == 0 || !Streams.TryGetValue(sfx, out var takes) || takes.Length == 0) return;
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

            int take = 0;
            if (takes.Length > 1)
            {
                // a random take, never the one this sound played last
                int last = LastTake.GetValueOrDefault(sfx, -1);
                take = Rng.Next(takes.Length - (last >= 0 ? 1 : 0));
                if (last >= 0 && take >= last) take++;
            }
            LastTake[sfx] = take;
            var (db, pitch) = Recorded.TryGetValue(sfx, out var r) ? (r.Db, r.Pitch) : (0f, 0f);
            player.Stream = takes[take];
            player.VolumeDb = db;
            player.PitchScale = 1 + pitch * (float)(Rng.NextDouble() * 2 - 1);
            player.Play();
        }
        catch (Exception e)
        {
            GD.PrintErr($"Could not play {sfx}: {e.Message}");
        }
    }

    /// <summary>The --dump-sfx dev option: writes every synthesized sound to <paramref name="dir"/> as a .wav file.</summary>
    public static void Dump(string dir)
    {
        var err = DirAccess.MakeDirRecursiveAbsolute(dir);
        if (err != Error.Ok && err != Error.AlreadyExists) { GD.PrintErr($"Could not create {dir}: {err}"); return; }
        foreach (Sfx s in Enum.GetValues<Sfx>())
        {
            if (Recorded.ContainsKey(s)) continue;
            var stream = ToStream(Synthesize(s));
            string path = System.IO.Path.Combine(dir, s + ".wav").Replace('\\', '/');
            err = stream.SaveToWav(path);
            if (err != Error.Ok) GD.PrintErr($"Could not save {path}: {err}");
            else GD.Print($"Wrote {path}");
            stream.Dispose();
        }
    }

    // ---------- synthesis ----------

    /// <summary>The peak every synthesized sound is normalized to.</summary>
    private const float Peak = 0.45f;

    private static float[] Synthesize(Sfx s)
    {
        float[] buf = s switch
        {
            Sfx.TurnStart => TurnStart(),
            Sfx.Victory => Phrase(new[] { 392.00f, 493.88f, 587.33f, 783.99f }, 0.14f, 1.3f),
            Sfx.Defeat => Phrase(new[] { 392.00f, 311.13f, 261.63f }, 0.22f, 1.3f),
            _ => new float[1],
        };
        Fade(buf, 0.002f, 0.03f);
        Normalize(buf, Peak);
        return buf;
    }

    private static int Samples(float seconds) => (int)(seconds * MixRate);

    /// <summary>A soft two-note call, rising a fifth.</summary>
    private static float[] TurnStart()
    {
        var b = new float[Samples(0.6f)];
        AddNote(b, 440.00f, 0f, 0.5f, 0.7f);
        AddNote(b, 659.25f, 0.11f, 0.49f, 0.7f);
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

    /// <summary>
    /// A marimba-like note: a wooden bar struck by a soft mallet. The fundamental rings longest; the bar's tuned upper
    /// partials (about 4x and 10x) die away quickly, and a few milliseconds of soft noise give the mallet's knock.
    /// </summary>
    private static void AddNote(float[] b, float freq, float start, float length, float gain)
    {
        var rng = new Random((int)freq);
        int s0 = Samples(start), n = Samples(length);
        float decay = 5f / length;
        float lp = 0;
        for (int i = 0; i < n && s0 + i < b.Length; i++)
        {
            float t = i / (float)MixRate;
            float attack = MathF.Min(1, t / 0.003f);
            float tail = MathF.Min(1, (n - i) / (float)Samples(0.02f)); // its tail never cuts off
            float tone = MathF.Sin(2 * MathF.PI * freq * t) * MathF.Exp(-t * decay)
                       + 0.22f * MathF.Sin(2 * MathF.PI * freq * 3.98f * t) * MathF.Exp(-t * decay * 5)
                       + 0.06f * MathF.Sin(2 * MathF.PI * freq * 9.9f * t) * MathF.Exp(-t * decay * 12);
            lp += 0.3f * ((float)(rng.NextDouble() * 2 - 1) - lp);
            float knock = 0.25f * lp * MathF.Exp(-t * 300);
            b[s0 + i] += gain * attack * tail * (tone + knock);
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
