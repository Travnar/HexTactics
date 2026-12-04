using Godot;

namespace Tactics.Game;

/// <summary>Orbit (right-drag), pan (middle-drag or WASD), zoom (mouse wheel), and a slow automatic orbit for the title screen.</summary>
public partial class CameraRig : Node3D
{
    public Camera3D Camera { get; private set; } = null!;
    /// <summary>Slowly circles the board (behind the title screen).</summary>
    public bool AutoOrbit { get; set; }

    private float _yaw = 0f;
    private float _pitch = -50f;
    private float _distance = 22f;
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
        if (AutoOrbit)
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
