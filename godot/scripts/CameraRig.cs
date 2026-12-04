using Godot;

namespace Tactics.Game;

/// <summary>Orbit (right-drag), pan (middle-drag or WASD), zoom (mouse wheel), and a slow automatic orbit for the title screen.</summary>
public partial class CameraRig : Node3D
{
    public Camera3D Camera { get; private set; } = null!;
    /// <summary>
    /// The title-screen view: the camera slowly circles the board, pulled back and shifted so the board sits in the
    /// right two-thirds of the screen (clear of the title menu). Turning it off restores the normal view.
    /// </summary>
    public bool TitleView
    {
        get => _titleView;
        set
        {
            if (_titleView == value) return;
            _titleView = value;
            ResetView();
        }
    }
    private bool _titleView;

    private const float DefaultYaw = 0f, DefaultPitch = -50f, DefaultDistance = 22f;
    private const float TitleDistance = 36f, TitleHOffset = -9f;
    /// <summary>In a match the board sits a little right of center, clear of the status and roster column on the left.</summary>
    private const float MatchHOffset = -1.5f;
    private float _yaw = DefaultYaw;
    private float _pitch = DefaultPitch;
    private float _distance = DefaultDistance;
    private const float MinDistance = 6f, MaxDistance = 45f, MinPitch = -85f, MaxPitch = -15f;
    private const float PanSpeed = 12f;

    public override void _Ready()
    {
        Camera = new Camera3D { Current = true, Fov = 55f };
        AddChild(Camera);
        Apply();
    }

    public override void _Process(double delta)
    {
        if (_titleView)
        {
            _yaw += Pacing.TitleOrbitDegreesPerSecond * (float)delta;
            Apply();
        }
        var move = Vector3.Zero;
        if (Input.IsKeyPressed(Key.W)) move.Z -= 1;
        if (Input.IsKeyPressed(Key.S)) move.Z += 1;
        if (Input.IsKeyPressed(Key.A)) move.X -= 1;
        if (Input.IsKeyPressed(Key.D)) move.X += 1;
        if (move != Vector3.Zero) Pan(move.Normalized() * PanSpeed * (float)delta);
    }

    public override void _UnhandledInput(InputEvent e)
    {
        switch (e)
        {
            case InputEventMouseMotion m when (m.ButtonMask & MouseButtonMask.Right) != 0:
                _yaw -= m.Relative.X * 0.3f;
                _pitch = Mathf.Clamp(_pitch - m.Relative.Y * 0.3f, MinPitch, MaxPitch);
                Apply();
                break;
            case InputEventMouseMotion m when (m.ButtonMask & MouseButtonMask.Middle) != 0:
                Pan(new Vector3(-m.Relative.X, 0, -m.Relative.Y) * 0.02f * _distance / 20f);
                break;
            case InputEventMouseButton b when b.Pressed && b.ButtonIndex == MouseButton.WheelUp:
                _distance = Mathf.Clamp(_distance * 0.9f, MinDistance, MaxDistance);
                Apply();
                break;
            case InputEventMouseButton b when b.Pressed && b.ButtonIndex == MouseButton.WheelDown:
                _distance = Mathf.Clamp(_distance * 1.1f, MinDistance, MaxDistance);
                Apply();
                break;
        }
    }

    /// <summary>Back to the starting yaw, pitch and distance (or the title view's, while it's on).</summary>
    public void ResetView()
    {
        _yaw = DefaultYaw;
        _pitch = DefaultPitch;
        _distance = _titleView ? TitleDistance : DefaultDistance;
        if (Camera != null) Camera.HOffset = _titleView ? TitleHOffset : MatchHOffset;
        Apply();
    }

    /// <summary>Centers the view on a point from the given distance (for --camera-focus close-ups).</summary>
    public void Focus(Vector3 target, float distance)
    {
        Position = target;
        _distance = Mathf.Clamp(distance, MinDistance, MaxDistance);
        Apply();
    }

    private void Pan(Vector3 local)
    {
        var basis = new Basis(Vector3.Up, Mathf.DegToRad(_yaw));
        Position += basis * local;
    }

    private void Apply()
    {
        if (Camera == null) return;
        Rotation = new Vector3(0, Mathf.DegToRad(_yaw), 0);
        var pitch = Mathf.DegToRad(_pitch);
        Camera.Position = new Vector3(0, -Mathf.Sin(pitch) * _distance, Mathf.Cos(pitch) * _distance);
        Camera.LookAt(GlobalPosition, Vector3.Up);
    }
}
