using System;
using VoiceCraft.Client.Services;
using VoiceCraft.Network;

namespace VoiceCraft.Client.Models.Settings;

public class NetworkSettings : Setting<NetworkSettings>
{
    public PositioningType PositioningType
    {
        get;
        set
        {
            field = value;
            OnUpdated?.Invoke(this);
        }
    } = PositioningType.Server;

    public string McWssListenIp
    {
        get;
        set
        {
            field = value;
            OnUpdated?.Invoke(this);
        }
    } = "127.0.0.1";

    public ushort McWssHostPort
    {
        get;
        set
        {
            field = value;
            OnUpdated?.Invoke(this);
        }
    } = 8080;

    // DOGSKIN: Xbox gamertag used to link the app to the player automatically (set by join links).
    public string Gamertag
    {
        get;
        set
        {
            field = value;
            OnUpdated?.Invoke(this);
        }
    } = string.Empty;

    public override event Action<NetworkSettings>? OnUpdated;

    public override object Clone()
    {
        var clone = (NetworkSettings)MemberwiseClone();
        clone.OnUpdated = null;
        return clone;
    }
}