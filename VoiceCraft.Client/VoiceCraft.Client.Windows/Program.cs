using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Threading;
using Microsoft.Win32;
using Avalonia;
using Microsoft.Extensions.DependencyInjection;
using SoundFlow.Abstracts;
using SoundFlow.Backends.MiniAudio;
using VoiceCraft.Client.Services;
using VoiceCraft.Client.Windows.Audio;
using VoiceCraft.Client.Windows.Permissions;
using VoiceCraft.Core;
using VoiceCraft.Core.Interfaces;
using VoiceCraft.Network.Clients;

namespace VoiceCraft.Client.Windows;

internal sealed class Program
{
    // Initialization code. Don't use any Avalonia, third-party APIs or any
    // SynchronizationContext-reliant code before AppMain is called: things aren't initialized
    // yet and stuff might break.
    [STAThread]
    public static void Main(string[] args)
    {
        var nativeStorage = new NativeStorageService();
        LogService.NativeStorageService = nativeStorage;
        LogService.Load();
        AppDomain.CurrentDomain.UnhandledException += CurrentDomainOnUnhandledException;

        //DOGSKIN join links: dogskin://open?ip=...&port=...&gt=...
        var link = args.FirstOrDefault(x => x.StartsWith("dogskin://", StringComparison.OrdinalIgnoreCase));
        _instanceMutex = new Mutex(true, @"Local\DOGSKIN.Voice.SingleInstance", out var firstInstance);
        if (!firstInstance && link != null && ForwardLinkToRunningInstance(link))
            return; //The open DOGSKIN window will handle it.
        RegisterLinkProtocol();
        if (firstInstance) StartLinkListener();
        if (link != null) App.ReceiveUri(link);

        try
        {
            if (!VcRuntimeBootstrapper.EnsureInstalledOrPrompt())
                return;

            App.ServiceCollection.AddSingleton<AudioEngine, MiniAudioEngine>();
            App.ServiceCollection.AddSingleton<HotKeyService, NativeHotKeyService>();
            App.ServiceCollection.AddSingleton<StorageService>(nativeStorage);
            App.ServiceCollection.AddSingleton<IBackgroundService>(x =>
                new NativeBackgroundService(x.GetRequiredService));
            App.ServiceCollection.AddSingleton<RegisteredAudioPreprocessor>(_ =>
                new RegisteredAudioPreprocessor(
                    Constants.SpeexDspPreprocessorGuid,
                    "AudioService.Preprocessors.Speex",
                    () => new SpeexDspPreprocessor(
                        Constants.SampleRate,
                        Constants.FrameSize,
                        Constants.RecordingChannels,
                        Constants.PlaybackChannels),
                    true,
                    true,
                    true));
            App.ServiceCollection.AddTransient<VoiceCraftClient>(x =>
                new LiteNetVoiceCraftClient(
                    x.GetRequiredService<IAudioEncoder>(),
                    x.GetRequiredService<IAudioDecoder>));
            App.ServiceCollection.AddTransient<Microsoft.Maui.ApplicationModel.Permissions.Microphone, Microphone>();
            BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);
        }
        finally
        {
            if (App.ServiceProvider != null)
            {
                var serviceProvider = App.ServiceProvider;
                serviceProvider.Dispose();
            }
        }
    }

    private const string LinkPipeName = "DOGSKIN.Voice.Links";
    private static Mutex? _instanceMutex;

    private static void RegisterLinkProtocol()
    {
        try
        {
            var exe = Environment.ProcessPath;
            if (string.IsNullOrEmpty(exe)) return;
            using var key = Registry.CurrentUser.CreateSubKey(@"Software\Classes\dogskin");
            key.SetValue("", "URL:DOGSKIN Voice");
            key.SetValue("URL Protocol", "");
            using var icon = key.CreateSubKey("DefaultIcon");
            icon.SetValue("", $"\"{exe}\",0");
            using var command = key.CreateSubKey(@"shell\open\command");
            command.SetValue("", $"\"{exe}\" \"%1\"");
        }
        catch (Exception ex)
        {
            LogService.Log(ex);
        }
    }

    private static bool ForwardLinkToRunningInstance(string link)
    {
        try
        {
            using var client = new NamedPipeClientStream(".", LinkPipeName, PipeDirection.Out);
            client.Connect(3000);
            using var writer = new StreamWriter(client);
            writer.AutoFlush = true;
            writer.WriteLine(link);
            return true;
        }
        catch (Exception ex)
        {
            LogService.Log(ex);
            return false;
        }
    }

    private static void StartLinkListener()
    {
        var thread = new Thread(() =>
        {
            while (true)
            {
                try
                {
                    using var server = new NamedPipeServerStream(LinkPipeName, PipeDirection.In, 1);
                    server.WaitForConnection();
                    using var reader = new StreamReader(server);
                    App.ReceiveUri(reader.ReadLine());
                }
                catch (Exception ex)
                {
                    LogService.Log(ex);
                    Thread.Sleep(1000);
                }
            }
        })
        {
            IsBackground = true,
            Name = "DOGSKIN link listener"
        };
        thread.Start();
    }

    // Avalonia configuration, don't remove; also used by visual designer.
    public static AppBuilder BuildAvaloniaApp()
    {
        return AppBuilder.Configure<App>()
            .UsePlatformDetect()
            .WithInterFont()
            .LogToTrace();
    }

    private static void CurrentDomainOnUnhandledException(object sender, UnhandledExceptionEventArgs e)
    {
        try
        {
            if (e.ExceptionObject is Exception ex)
                LogService.LogCrash(ex); //Log it
        }
        catch (Exception writeEx)
        {
            Debug.WriteLine(writeEx); //We don't want to crash if the log failed.
        }
    }
}
