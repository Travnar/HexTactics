using Godot;

namespace Tactics.Game;

/// <summary>A word or number ("-2", "Blocked") that rises from a point on the board and fades over <see cref="Pacing.FloatText"/>.</summary>
public static class FloatingText
{
    /// <summary>How far the text rises while it fades, in world units.</summary>
    private const float Rise = 0.8f;
    /// <summary>The share of <see cref="Pacing.FloatText"/> the text holds full color before fading.</summary>
    private const float HoldShare = 0.4f;
    /// <summary>The share of <see cref="Pacing.FloatText"/> it spends fading out, after the hold.</summary>
    private const float FadeShare = 1f - HoldShare;

    /// <summary>
    /// Adds the text under <paramref name="parent"/> at <paramref name="at"/> and returns it; it frees itself when it has
    /// faded. Its tween stops while the game is paused.
    /// </summary>
    public static Label3D Spawn(Node3D parent, Vector3 at, string text, Color color)
    {
        var label = new Label3D
        {
            Name = "FloatingText",
            Text = text,
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            NoDepthTest = true, // readable in front of the figure and the terrain
            RenderPriority = 10,
            OutlineRenderPriority = 9,
            FontSize = 72,
            PixelSize = 0.006f,
            OutlineSize = 14,
            OutlineModulate = VisualCatalog.FloatingTextOutline,
            Modulate = color,
            Position = at,
        };
        parent.AddChild(label);
        var tween = label.CreateTween().SetPauseMode(Tween.TweenPauseMode.Stop).SetParallel();
        tween.TweenProperty(label, "position:y", at.Y + Rise, Pacing.FloatText)
            .SetTrans(Tween.TransitionType.Quad).SetEase(Tween.EaseType.Out);
        // Hold full color for the first part, then fade out.
        tween.TweenProperty(label, "modulate:a", 0f, Pacing.FloatText * FadeShare).SetDelay(Pacing.FloatText * HoldShare);
        tween.TweenProperty(label, "outline_modulate:a", 0f, Pacing.FloatText * FadeShare).SetDelay(Pacing.FloatText * HoldShare);
        tween.Chain().TweenCallback(Callable.From(label.QueueFree));
        return label;
    }
}
