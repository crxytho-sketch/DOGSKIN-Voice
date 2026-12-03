using System;
using System.Threading;
using System.Threading.Tasks;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Microsoft.Maui.ApplicationModel;
using SoundFlow.Abstracts.Devices;
using SoundFlow.Enums;
using VoiceCraft.Client.Audio;
using VoiceCraft.Client.Services;
using VoiceCraft.Client.ViewModels.Data;
using VoiceCraft.Core;
using VoiceCraft.Core.Audio;

namespace VoiceCraft.Client.ViewModels.Settings;

public partial class InputSettingsViewModel(
    NavigationService navigationService,
    AudioService audioService,
    NotificationService notificationService,
    PermissionsService permissionsService,
    SettingsService settingsService)
    : ViewModelBase, IDisposable
{
    private readonly Lock _lock = new();

    [ObservableProperty]
    public partial InputSettingsDataViewModel InputSettingsData { get; set; } = new(settingsService, audioService);

    [ObservableProperty] public partial bool IsRecording { get; set; }
    [ObservableProperty] public partial float MicrophoneValue { get; set; }
    [ObservableProperty] public partial bool DetectingVoiceActivity { get; set; }
    /// <summary>DOGSKIN: plays your own microphone back to you while testing.</summary>
    [ObservableProperty] public partial bool IsMonitoring { get; set; }

    private AudioCaptureDevice? _captureDevice;
    private CombinedAudioPreprocessor? _audioPreprocessor;
    private AudioPlaybackDevice? _monitorDevice;

    // Mono loop-back buffer between the microphone and the monitor player (max ~0.5 s).
    private readonly Lock _ringLock = new();
    private readonly float[] _ring = new float[Constants.SampleRate / 2];
    private int _ringRead;
    private int _ringCount;
    private const int MaxMonitorLatency = Constants.SampleRate / 1000 * 150; // drop anything older than 150 ms

    public void Dispose()
    {
        InputSettingsData.Dispose();
        CloseMonitor();
        CloseRecorder();
        GC.SuppressFinalize(this);
    }

    [RelayCommand]
    private void Test()
    {
        if (CloseRecorder())
            return;
        _ = OpenRecorder();
    }

    [RelayCommand]
    private async Task ToggleMonitor()
    {
        if (_monitorDevice != null)
        {
            CloseMonitor();
            return;
        }

        if (!IsRecording) await OpenRecorder();
        if (!IsRecording)
        {
            IsMonitoring = false;
            return;
        }

        OpenMonitor();
    }

    private void OpenMonitor()
    {
        try
        {
            lock (_lock)
            {
                ClearRing();
                var output = settingsService.OutputSettings;
                _monitorDevice = audioService.InitializePlaybackDevice(
                    Constants.SampleRate,
                    Constants.PlaybackChannels,
                    Constants.FrameSize,
                    output.OutputDevice);
                var provider = new CallbackProvider(_monitorDevice.Engine, _monitorDevice.Format, ReadMonitor);
                _monitorDevice.MasterMixer.AddComponent(provider);
                _monitorDevice.Start();
                IsMonitoring = true;
            }
        }
        catch (Exception ex)
        {
            CloseMonitor();
            // ReSharper disable once InconsistentlySynchronizedField
            notificationService.SendErrorNotification(
                "Settings.Input.Notification.Badge",
                ex.Message);
        }
    }

    private bool CloseMonitor()
    {
        lock (_lock)
        {
            IsMonitoring = false;
            if (_monitorDevice == null) return false;
            _monitorDevice.Stop();
            _monitorDevice.Dispose();
            _monitorDevice = null;
            ClearRing();
            return true;
        }
    }

    private void ClearRing()
    {
        lock (_ringLock)
        {
            _ringRead = 0;
            _ringCount = 0;
        }
    }

    private void PushRing(ReadOnlySpan<float> samples)
    {
        lock (_ringLock)
        {
            foreach (var sample in samples)
            {
                var write = (_ringRead + _ringCount) % _ring.Length;
                _ring[write] = sample;
                if (_ringCount < _ring.Length) _ringCount++;
                else _ringRead = (_ringRead + 1) % _ring.Length;
            }

            // Keep the echo close to real time.
            if (_ringCount > MaxMonitorLatency)
            {
                var drop = _ringCount - MaxMonitorLatency;
                _ringRead = (_ringRead + drop) % _ring.Length;
                _ringCount -= drop;
            }
        }
    }

    private int ReadMonitor(Span<float> buffer)
    {
        var channels = Constants.PlaybackChannels;
        var volume = settingsService.OutputSettings.OutputVolume;
        lock (_ringLock)
        {
            for (var i = 0; i + channels <= buffer.Length; i += channels)
            {
                var sample = 0f;
                if (_ringCount > 0)
                {
                    sample = _ring[_ringRead] * volume;
                    _ringRead = (_ringRead + 1) % _ring.Length;
                    _ringCount--;
                }

                for (var c = 0; c < channels; c++) buffer[i + c] = sample;
            }
        }

        return buffer.Length;
    }

    [RelayCommand]
    private void Cancel()
    {
        if (DisableBackButton) return;
        navigationService.Back();
    }

    public override void OnAppearing(object? data = null)
    {
        base.OnAppearing(data);
        InputSettingsData.ReloadDevices();
    }

    public override void OnDisappearing()
    {
        base.OnDisappearing();
        CloseMonitor();
        CloseRecorder();
    }

    private async Task OpenRecorder()
    {
        try
        {
            if (await permissionsService.CheckAndRequestPermission<Permissions.Microphone>() !=
                PermissionStatus.Granted)
                throw new PermissionException("Settings.Input.Permissions.MicrophoneNotGranted");

            lock (_lock)
            {
                var denoiser = audioService.GetAudioPreprocessor(InputSettingsData.Denoiser);
                var gainController = audioService.GetAudioPreprocessor(InputSettingsData.AutomaticGainController);
                _audioPreprocessor = new CombinedAudioPreprocessor(gainController, denoiser, null);
                _captureDevice = audioService.InitializeCaptureDevice(
                    Constants.SampleRate,
                    Constants.RecordingChannels,
                    Constants.FrameSize,
                    InputSettingsData.InputDevice,
                    InputSettingsData.HardwarePreprocessorsEnabled);
                _captureDevice.Start();
                _captureDevice.OnAudioProcessed += Write;
                IsRecording = true;
            }
        }
        catch (Exception ex)
        {
            CloseRecorder();
            // ReSharper disable once InconsistentlySynchronizedField
            notificationService.SendErrorNotification(
                "Settings.Input.Notification.Badge",
                ex.Message);
        }
    }


    private void Write(Span<float> buffer, Capability _)
    {
        if (!IsRecording) return;
        _audioPreprocessor?.Process(buffer);

        var floatCount = SampleVolume.Read(buffer, InputSettingsData.InputVolume);
        var loudness = SampleLoudness.Read(buffer[..floatCount]);
        MicrophoneValue = loudness;
        DetectingVoiceActivity = loudness >= InputSettingsData.MicrophoneSensitivity;
        if (_monitorDevice != null) PushRing(buffer[..floatCount]);
    }

    private bool CloseRecorder()
    {
        CloseMonitor(); // no microphone = nothing to hear
        lock (_lock)
        {
            var result = false;
            IsRecording = false;
            MicrophoneValue = 0;
            DetectingVoiceActivity = false;

            if (_captureDevice != null)
            {
                _captureDevice.Stop();
                _captureDevice.Dispose();
                _captureDevice = null;
                result = true;
            }

            _audioPreprocessor?.Dispose();
            _audioPreprocessor = null;
            return result;
        }
    }
}