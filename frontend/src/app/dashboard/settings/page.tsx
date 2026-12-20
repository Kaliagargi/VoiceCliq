"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Accessibility, Bell, Loader2, Palette, Save, User as UserIcon, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, Input, Label, Switch } from "@/components/ui";
import { extractApiError } from "@/lib/utils";
import { fetchCurrentUser, fetchPreferences, updateCurrentUser, updatePreferences } from "@/services/users.service";
import { useAuthStore } from "@/stores/auth.store";
import { usePreferencesStore } from "@/stores/preferences.store";
import type { UserPreferences } from "@/types/api";

export default function SettingsPage() {
  const { user, setUser } = useAuthStore();
  const { preferences, setPreferences, replacePreferences } = usePreferencesStore();
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const userQuery = useQuery({ queryKey: ["me"], queryFn: fetchCurrentUser });
  const prefQuery = useQuery({ queryKey: ["preferences"], queryFn: fetchPreferences });

  const name = nameDraft ?? userQuery.data?.name ?? user?.name ?? "";

  useEffect(() => {
    if (userQuery.data) {
      setUser(userQuery.data);
    }
  }, [userQuery.data, setUser]);

  useEffect(() => {
    if (prefQuery.data?.preferences) {
      replacePreferences(prefQuery.data.preferences);
    }
  }, [prefQuery.data, replacePreferences]);

  const profileMutation = useMutation({
    mutationFn: () => updateCurrentUser(name.trim()),
    onSuccess: (updated) => {
      setUser(updated);
      setNameDraft(null);
      toast.success("Profile updated");
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to update profile")),
  });

  const prefMutation = useMutation({
    mutationFn: (patch: Partial<UserPreferences>) => updatePreferences(patch),
    onSuccess: (updated) => {
      replacePreferences(updated);
      toast.success("Preferences saved");
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to save preferences")),
  });

  function updatePref<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) {
    setPreferences({ [key]: value });
    prefMutation.mutate({ [key]: value });
  }

  const voices = prefQuery.data?.availableVoices ?? [
    { id: "Joanna", label: "Joanna (US English, Female)", language: "en-US" },
    { id: "Matthew", label: "Matthew (US English, Male)", language: "en-US" },
    { id: "Aditi", label: "Aditi (Indian English / Hindi, Female)", language: "en-IN" },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your profile, theme, accessibility options, and audio description preferences.
        </p>
      </div>

      {/* Profile */}
      <Card className="p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-4">
          <UserIcon className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">Profile</h2>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="settings-name">Full name</Label>
            <Input
              id="settings-name"
              value={name}
              onChange={(e) => setNameDraft(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settings-email">Email address</Label>
            <Input id="settings-email" value={user?.email ?? ""} disabled />
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <Button
            onClick={() => profileMutation.mutate()}
            disabled={profileMutation.isPending || name.trim().length < 2}
          >
            {profileMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Profile
          </Button>
        </div>
      </Card>

      {/* Appearance */}
      <Card className="p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-4">
          <Palette className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">Theme &amp; Appearance</h2>
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          {(["light", "dark", "system"] as const).map((mode) => (
            <Button
              key={mode}
              variant={preferences.theme === mode ? "default" : "outline"}
              onClick={() => updatePref("theme", mode)}
              className="capitalize"
            >
              {mode}
            </Button>
          ))}
        </div>
      </Card>

      {/* Audio Descriptions */}
      <Card className="p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-4">
          <Volume2 className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">Audio Description Preferences</h2>
        </div>
        <div className="mt-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-ad-enabled">Enable audio descriptions</Label>
              <p className="text-xs text-muted-foreground">
                Show synchronized description markers and playback controls by default.
              </p>
            </div>
            <Switch
              id="pref-ad-enabled"
              label="Enable audio descriptions"
              checked={preferences.audioDescriptionsEnabled}
              onCheckedChange={(v) => updatePref("audioDescriptionsEnabled", v)}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-ad-autoplay">Auto-play descriptions during playback</Label>
              <p className="text-xs text-muted-foreground">
                Automatically play synthesized audio cues as the video reaches them.
              </p>
            </div>
            <Switch
              id="pref-ad-autoplay"
              label="Auto-play descriptions"
              checked={preferences.autoPlayDescriptions}
              onCheckedChange={(v) => updatePref("autoPlayDescriptions", v)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pref-voice">Amazon Polly Voice</Label>
              <select
                id="pref-voice"
                value={preferences.voiceId}
                onChange={(e) => updatePref("voiceId", e.target.value)}
                className="flex h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pref-verbosity">Description Verbosity</Label>
              <select
                id="pref-verbosity"
                value={preferences.verbosity}
                onChange={(e) =>
                  updatePref("verbosity", e.target.value as UserPreferences["verbosity"])
                }
                className="flex h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="concise">Concise</option>
                <option value="standard">Standard</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex justify-between text-sm">
                <Label htmlFor="pref-speed">Speech Speed</Label>
                <span className="font-mono text-xs text-muted-foreground">
                  {preferences.speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                id="pref-speed"
                type="range"
                min="0.5"
                max="2.0"
                step="0.05"
                value={preferences.speechRate}
                onChange={(e) => updatePref("speechRate", Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-sm">
                <Label htmlFor="pref-volume">Description Volume</Label>
                <span className="font-mono text-xs text-muted-foreground">
                  {Math.round(preferences.descriptionVolume * 100)}%
                </span>
              </div>
              <input
                id="pref-volume"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={preferences.descriptionVolume}
                onChange={(e) => updatePref("descriptionVolume", Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Accessibility */}
      <Card className="p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-4">
          <Accessibility className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">Accessibility</h2>
        </div>
        <div className="mt-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-contrast">High Contrast Mode</Label>
              <p className="text-xs text-muted-foreground">Increases borders and text contrast across the app.</p>
            </div>
            <Switch
              id="pref-contrast"
              label="High contrast mode"
              checked={preferences.highContrast}
              onCheckedChange={(v) => updatePref("highContrast", v)}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-motion">Reduced Motion</Label>
              <p className="text-xs text-muted-foreground">Minimizes transitions and non-essential animations.</p>
            </div>
            <Switch
              id="pref-motion"
              label="Reduced motion"
              checked={preferences.reducedMotion}
              onCheckedChange={(v) => updatePref("reducedMotion", v)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Interface Text Size</Label>
            <div className="flex flex-wrap gap-2">
              {(["normal", "large", "xlarge"] as const).map((sz) => (
                <Button
                  key={sz}
                  variant={preferences.fontSize === sz ? "default" : "outline"}
                  size="sm"
                  onClick={() => updatePref("fontSize", sz)}
                  className="capitalize"
                >
                  {sz === "xlarge" ? "Extra Large" : sz}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Notifications */}
      <Card className="p-6">
        <div className="flex items-center gap-2.5 border-b border-border pb-4">
          <Bell className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">Notifications</h2>
        </div>
        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-email-notif">Email notifications</Label>
              <p className="text-xs text-muted-foreground">Receive updates when long videos finish processing.</p>
            </div>
            <Switch
              id="pref-email-notif"
              label="Email notifications"
              checked={preferences.emailNotifications}
              onCheckedChange={(v) => updatePref("emailNotifications", v)}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="pref-proc-alerts">In-app processing alerts</Label>
              <p className="text-xs text-muted-foreground">Display toast notifications for processing status changes.</p>
            </div>
            <Switch
              id="pref-proc-alerts"
              label="In-app processing alerts"
              checked={preferences.processingAlerts}
              onCheckedChange={(v) => updatePref("processingAlerts", v)}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
