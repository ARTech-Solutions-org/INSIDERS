import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useGetRatingConfig, useUpdateRatingConfig, getGetRatingConfigQueryKey, useListAdmins, useCreateAdminInvitation, useUpdateAdmin, useDeleteAdmin, getListAdminsQueryKey } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Loader2, Settings2, Save, AlertTriangle, Users, Copy, Plus, Trash2, HardDrive, ShieldCheck, RefreshCw, Database } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getAuthToken } from '@/lib/auth';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

const formSchema = z.object({
  clientRatingWeight: z.coerce.number<string | number>().min(0).max(1),
  punctualityWeight: z.coerce.number<string | number>().min(0).max(1),
  reliabilityWeight: z.coerce.number<string | number>().min(0).max(1),
  gracePeriodMinutes: z.coerce.number<string | number>().min(0),
  punctualityPenaltyPerInterval: z.coerce.number<string | number>().min(0),
  punctualityIntervalMinutes: z.coerce.number<string | number>().min(1),
  reliabilityWindowDays: z.coerce.number<string | number>().min(1),
  noShowPenalty: z.coerce.number<string | number>().min(0),
  lateCancellationPenalty: z.coerce.number<string | number>().min(0),
  lateCancellationWindowHours: z.coerce.number<string | number>().min(0),
  reliabilityFlagThreshold: z.coerce.number<string | number>().min(1),
  defaultSuspensionDays: z.coerce.number<string | number>().min(1),
}).refine((data) => {
  const sum = data.clientRatingWeight + data.punctualityWeight + data.reliabilityWeight;
  return Math.abs(sum - 1) < 0.01;
}, {
  message: "The sum of the three weights must equal exactly 1.0",
  path: ["clientRatingWeight"], // attach error to one of the fields
});

export default function Settings() {
  const [activeTab, setActiveTab] = useState<'rating' | 'admins' | 'storage'>('rating');
  const { data: config, isLoading } = useGetRatingConfig();
  const { mutateAsync: updateConfig, isPending: isUpdating } = useUpdateRatingConfig();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<z.input<typeof formSchema>, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      clientRatingWeight: 0.5,
      punctualityWeight: 0.3,
      reliabilityWeight: 0.2,
      gracePeriodMinutes: 10,
      punctualityPenaltyPerInterval: 0.5,
      punctualityIntervalMinutes: 10,
      reliabilityWindowDays: 30,
      noShowPenalty: 1.0,
      lateCancellationPenalty: 0.5,
      lateCancellationWindowHours: 24,
      reliabilityFlagThreshold: 3,
      defaultSuspensionDays: 14,
    },
  });

  useEffect(() => {
    if (config) {
      form.reset({
        clientRatingWeight: config.clientRatingWeight || 0.5,
        punctualityWeight: config.punctualityWeight || 0.3,
        reliabilityWeight: config.reliabilityWeight || 0.2,
        gracePeriodMinutes: config.gracePeriodMinutes || 10,
        punctualityPenaltyPerInterval: config.punctualityPenaltyPerInterval || 0.5,
        punctualityIntervalMinutes: config.punctualityIntervalMinutes || 10,
        reliabilityWindowDays: config.reliabilityWindowDays || 30,
        noShowPenalty: config.noShowPenalty || 1.0,
        lateCancellationPenalty: config.lateCancellationPenalty || 0.5,
        lateCancellationWindowHours: config.lateCancellationWindowHours || 24,
        reliabilityFlagThreshold: config.reliabilityFlagThreshold || 3,
        defaultSuspensionDays: config.defaultSuspensionDays || 14,
      });
    }
  }, [config, form]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    try {
      await updateConfig({ data: values });
      queryClient.invalidateQueries({ queryKey: getGetRatingConfigQueryKey() });
      toast({
        title: "Settings Saved",
        description: "Rating engine configuration has been updated and a background recalculation was triggered.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err.response?.data?.error || "Failed to update configuration",
      });
    }
  }

  const { clientRatingWeight, punctualityWeight, reliabilityWeight } = form.watch();
  const sum = Number(clientRatingWeight || 0) + Number(punctualityWeight || 0) + Number(reliabilityWeight || 0);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-4 p-4 md:p-8 pt-6">
      <div className="flex items-center justify-between space-y-2">
        <h2 className="text-3xl font-bold tracking-tight">System Settings</h2>
      </div>

      <div className="flex gap-4 border-b">
        <Button 
          variant={activeTab === 'rating' ? 'default' : 'ghost'} 
          className="rounded-none rounded-t-lg"
          onClick={() => setActiveTab('rating')}
        >
          <Settings2 className="w-4 h-4 mr-2" />
          Rating Engine
        </Button>
        <Button 
          variant={activeTab === 'admins' ? 'default' : 'ghost'} 
          className="rounded-none rounded-t-lg"
          onClick={() => setActiveTab('admins')}
        >
          <Users className="w-4 h-4 mr-2" />
          Admins Management
        </Button>
        <Button
          variant={activeTab === 'storage' ? 'default' : 'ghost'}
          className="rounded-none rounded-t-lg"
          onClick={() => setActiveTab('storage')}
        >
          <HardDrive className="w-4 h-4 mr-2" />
          Storage Cleanup
        </Button>
      </div>

      {activeTab === 'rating' && (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            
            {/* Weights Configuration */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings2 className="h-5 w-5" />
                  Composite Rating Weights
                </CardTitle>
                <CardDescription>
                  Configure how the 3 factors combine into the usher's overall score.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert variant={Math.abs(sum - 1) > 0.01 ? "destructive" : "default"}>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Total Weight: {(sum * 100).toFixed(0)}%</AlertTitle>
                  <AlertDescription>
                    Weights must exactly equal 1.0 (100%).
                  </AlertDescription>
                </Alert>

                <FormField
                  control={form.control}
                  name="clientRatingWeight"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Client Rating Weight (e.g., 0.5)</FormLabel>
                      <FormControl>
                        <Input type="number" step="0.01" {...field} />
                      </FormControl>
                      <FormDescription>Weight of the average client stars (0-5 scale).</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="punctualityWeight"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Punctuality Weight (e.g., 0.3)</FormLabel>
                      <FormControl>
                        <Input type="number" step="0.01" {...field} />
                      </FormControl>
                      <FormDescription>Weight of the check-in time adherence.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="reliabilityWeight"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Reliability Weight (e.g., 0.2)</FormLabel>
                      <FormControl>
                        <Input type="number" step="0.01" {...field} />
                      </FormControl>
                      <FormDescription>Weight of absences and cancellations.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Punctuality Details */}
            <Card>
              <CardHeader>
                <CardTitle>Punctuality Configuration</CardTitle>
                <CardDescription>Rules for deducting points for late check-ins.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="gracePeriodMinutes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Grace Period (minutes)</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} />
                      </FormControl>
                      <FormDescription>Time allowed before penalties start.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="punctualityPenaltyPerInterval"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Rating Penalty</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.1" {...field} />
                        </FormControl>
                        <FormDescription>Rating points lost</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="punctualityIntervalMinutes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Per Interval (minutes)</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormDescription>Block of time</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Reliability Details */}
            <Card className="md:col-span-2">
              <CardHeader>
                <CardTitle>Reliability & Cancellations</CardTitle>
                <CardDescription>Rules for no-shows and late cancellations.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-6 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="noShowPenalty"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>No-Show Rating Penalty</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.1" {...field} />
                        </FormControl>
                        <FormDescription>Rating points deducted for a missed event.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="lateCancellationPenalty"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Late Cancel Rating Penalty</FormLabel>
                          <FormControl>
                            <Input type="number" step="0.1" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="lateCancellationWindowHours"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Window (Hours)</FormLabel>
                          <FormControl>
                            <Input type="number" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="reliabilityWindowDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Lookback Window (Days)</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormDescription>How far back to count incidents.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="reliabilityFlagThreshold"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Auto-Flag Threshold</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormDescription>Number of incidents within the lookback window before an usher is flagged.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="defaultSuspensionDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Default Suspension Duration (Days)</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} />
                        </FormControl>
                        <FormDescription>The default number of days an account is suspended for.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isUpdating}>
              {isUpdating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Save className="mr-2 h-4 w-4" />
              Save Configuration
            </Button>
          </div>
        </form>
      </Form>
      )}

      {activeTab === 'admins' && <AdminsManagement />}
      {activeTab === 'storage' && <StorageCleanup />}
    </div>
  );
}

type CleanupCategory = 'checkin_photos' | 'abandoned_registrations' | 'orphaned_files';

interface StoragePreviewResponse {
  bucketName: string;
  freeTierLimitBytes: number;
  totalObjects: number;
  totalBytes: number;
  protectedStats: { count: number; bytes: number };
  categoryStats: Record<
    CleanupCategory,
    { totalCount: number; totalBytes: number; matchingCount: number; matchingBytes: number }
  >;
  matchingTotalCount: number;
  matchingTotalBytes: number;
  cutoffIso: string | null;
}

const CLEANUP_CATEGORY_META: Array<{
  id: CleanupCategory;
  title: string;
  description: string;
}> = [
  {
    id: 'checkin_photos',
    title: 'Event Check-in Selfies',
    description: 'Attendance selfies taken by ushers at event check-in. Safe to remove after events conclude; attendance logs stay in the database.',
  },
  {
    id: 'abandoned_registrations',
    title: 'Abandoned Registration Uploads',
    description: 'Photos uploaded by visitors who started signing up but never submitted a registration. Not linked to any usher.',
  },
  {
    id: 'orphaned_files',
    title: 'Replaced & Orphaned Files',
    description: 'Old storage files left behind after an usher updated their profile photo or ID card and no longer referenced in the database.',
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

function getApiBaseUrl(): string {
  return import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
}

async function storageApiRequest<T>(path: string, body: unknown): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Storage operation failed');
  }
  return data as T;
}

function StorageCleanup() {
  const { toast } = useToast();
  const [categories, setCategories] = useState<CleanupCategory[]>(['checkin_photos', 'abandoned_registrations']);
  const [cutoffMode, setCutoffMode] = useState<'days' | 'date' | 'all'>('days');
  const [olderThanDays, setOlderThanDays] = useState<number>(30);
  const [beforeDate, setBeforeDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });

  const [preview, setPreview] = useState<StoragePreviewResponse | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const runPreview = async (
    nextCategories = categories,
    nextMode = cutoffMode,
    nextDays = olderThanDays,
    nextDate = beforeDate,
  ) => {
    setIsScanning(true);
    setScanError(null);
    try {
      const data = await storageApiRequest<StoragePreviewResponse>('/api/admin/storage/preview', {
        categories: nextCategories,
        cutoffMode: nextMode,
        olderThanDays: nextDays,
        beforeDate: nextDate,
      });
      setPreview(data);
    } catch (err: any) {
      setScanError(err?.message || 'Failed to scan storage');
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (cutoffMode === 'date' && !beforeDate) return;
    if (cutoffMode === 'days' && (!olderThanDays || olderThanDays < 1)) return;
    runPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, cutoffMode, olderThanDays, beforeDate]);

  const toggleCategory = (cat: CleanupCategory, checked: boolean) => {
    setCategories((prev) =>
      checked ? (prev.includes(cat) ? prev : [...prev, cat]) : prev.filter((item) => item !== cat),
    );
  };

  const handleCleanup = async () => {
    if (categories.length === 0) return;
    setIsCleaning(true);
    try {
      const res = await storageApiRequest<{
        deletedCount: number;
        freedBytes: number;
        failedCount: number;
      }>('/api/admin/storage/cleanup', {
        categories,
        cutoffMode,
        olderThanDays,
        beforeDate,
      });
      toast({
        title: 'Storage Cleanup Complete',
        description: `Removed ${res.deletedCount} files from storage and freed ${formatBytes(res.freedBytes)}. Database records were not modified.`,
      });
      await runPreview();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Cleanup Failed',
        description: err?.message || 'Could not clear selected storage files.',
      });
    } finally {
      setIsCleaning(false);
    }
  };

  const usagePercent = preview
    ? Math.min(100, (preview.totalBytes / preview.freeTierLimitBytes) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-lg">
                <HardDrive className="h-5 w-5" />
                Cloudflare R2 Storage Usage
              </CardTitle>
              <Button variant="outline" size="sm" onClick={() => runPreview()} disabled={isScanning}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isScanning ? 'animate-spin' : ''}`} />
                Refresh Scan
              </Button>
            </div>
            <CardDescription>
              Free plan includes 10 GB of object storage per month.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {preview ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-2xl font-bold">{formatBytes(preview.totalBytes)}</span>
                  <span className="text-xs text-muted-foreground">
                    of 10 GB free ({usagePercent.toFixed(2)}%) · {preview.totalObjects.toLocaleString()} files
                  </span>
                </div>
                <Progress value={usagePercent} />
              </>
            ) : (
              <div className="text-sm text-muted-foreground flex items-center gap-2">
                {isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {scanError ? <span className="text-destructive">{scanError}</span> : 'Scanning R2 storage bucket...'}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
              Protected Essential Files (Never Deleted)
            </CardTitle>
            <CardDescription>
              Usher profile photos, National IDs (front &amp; back), and uploaded usher documents are permanently excluded from cleanup.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-bold">
                {preview ? preview.protectedStats.count.toLocaleString() : '—'} files
              </span>
              <span className="text-sm font-medium text-muted-foreground">
                {preview ? formatBytes(preview.protectedStats.bytes) : '—'} locked safe
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1">
              <Database className="h-3.5 w-3.5 shrink-0" />
              <span>Zero database records are ever deleted — cleanup affects R2 files only.</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>1. Choose What to Clean</CardTitle>
            <CardDescription>
              Select which non-essential file categories to remove from R2 storage.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {CLEANUP_CATEGORY_META.map((cat) => {
              const checked = categories.includes(cat.id);
              const stats = preview?.categoryStats[cat.id];
              return (
                <label
                  key={cat.id}
                  htmlFor={`cleanup-cat-${cat.id}`}
                  className="flex items-start gap-3 rounded-lg border p-3.5 cursor-pointer hover:bg-muted/40 transition-colors"
                >
                  <Checkbox
                    id={`cleanup-cat-${cat.id}`}
                    checked={checked}
                    onCheckedChange={(val) => toggleCategory(cat.id, Boolean(val))}
                    className="mt-0.5"
                  />
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm">{cat.title}</span>
                      {stats && (
                        <Badge variant="secondary" className="font-mono text-xs">
                          {stats.matchingCount} / {stats.totalCount} ({formatBytes(stats.matchingBytes)})
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{cat.description}</p>
                  </div>
                </label>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Choose Time Cutoff</CardTitle>
            <CardDescription>
              Only files uploaded before the selected time will be deleted.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label>Filter Mode</Label>
              <Select value={cutoffMode} onValueChange={(v) => setCutoffMode(v as 'days' | 'date' | 'all')}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="days">Older than X days</SelectItem>
                  <SelectItem value="date">Uploaded before a specific date</SelectItem>
                  <SelectItem value="all">All files in selected categories</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {cutoffMode === 'days' && (
              <div className="space-y-3">
                <Label htmlFor="older-than-days">Delete files older than (days)</Label>
                <div className="flex flex-wrap gap-2">
                  {[7, 30, 60, 90, 180].map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant={olderThanDays === preset ? 'default' : 'outline'}
                      onClick={() => setOlderThanDays(preset)}
                    >
                      {preset} days
                    </Button>
                  ))}
                </div>
                <Input
                  id="older-than-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={olderThanDays}
                  onChange={(e) => setOlderThanDays(Math.max(1, parseInt(e.target.value || '1', 10)))}
                />
              </div>
            )}

            {cutoffMode === 'date' && (
              <div className="space-y-2">
                <Label htmlFor="before-date">Delete files uploaded before date</Label>
                <Input
                  id="before-date"
                  type="date"
                  value={beforeDate}
                  onChange={(e) => setBeforeDate(e.target.value)}
                />
              </div>
            )}

            {cutoffMode === 'all' && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>All matching files selected</AlertTitle>
                <AlertDescription>
                  Every file in the checked non-essential categories will be removed regardless of upload date. Essential usher photos, IDs, and documents remain safe.
                </AlertDescription>
              </Alert>
            )}

            <div className="rounded-lg border bg-muted/40 p-4 space-y-2">
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Cleanup Preview
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xl font-bold">
                  {preview ? `${preview.matchingTotalCount.toLocaleString()} files` : '—'}
                </span>
                <span className="text-sm font-semibold text-primary">
                  {preview ? `${formatBytes(preview.matchingTotalBytes)} to free` : ''}
                </span>
              </div>
              {preview?.cutoffIso && (
                <p className="text-xs text-muted-foreground">
                  Cutoff: files uploaded before {new Date(preview.cutoffIso).toLocaleDateString()}
                </p>
              )}
            </div>
          </CardContent>
          <CardFooter className="flex justify-end border-t pt-4">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="destructive"
                  disabled={
                    isCleaning ||
                    isScanning ||
                    categories.length === 0 ||
                    !preview ||
                    preview.matchingTotalCount === 0
                  }
                >
                  {isCleaning ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Trash2 className="w-4 h-4 mr-2" />}
                  Clear Storage Data
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Confirm Storage Cleanup</AlertDialogTitle>
                  <AlertDialogDescription asChild>
                    <div className="space-y-2 text-sm text-muted-foreground">
                      <p>
                        You are about to permanently delete{' '}
                        <strong className="text-foreground">
                          {preview?.matchingTotalCount.toLocaleString() ?? 0} files (
                          {formatBytes(preview?.matchingTotalBytes ?? 0)})
                        </strong>{' '}
                        from Cloudflare R2 storage.
                      </p>
                      <p>
                        <strong className="text-foreground">Protected:</strong> Usher profile photos, National IDs, usher documents, and all PostgreSQL database records will NOT be touched.
                      </p>
                    </div>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={handleCleanup}
                  >
                    Yes, Clear Selected Storage
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}

function AdminsManagement() {
  const { data: admins, isLoading } = useListAdmins();
  const { mutateAsync: createInvite, isPending: isInviting } = useCreateAdminInvitation();
  const { mutateAsync: updateAdmin } = useUpdateAdmin();
  const { mutateAsync: deleteAdmin } = useDeleteAdmin();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const handleInvite = async () => {
    try {
      const res = await createInvite();
      const link = `${window.location.origin}/register-admin?token=${res.token}`;
      navigator.clipboard.writeText(link);
      toast({
        title: "Invitation Created",
        description: "The invitation link has been copied to your clipboard.",
      });
    } catch (e) {
      toast({
        title: "Error",
        description: "Failed to create invitation link.",
        variant: "destructive",
      });
    }
  };

  const handleUpdateFinanceAccess = async (adminId: number, canManageFinance: boolean) => {
    try {
      await updateAdmin({ id: adminId, data: { canManageFinance } });
      toast({
        title: "Updated",
        description: "Admin finance access has been updated.",
      });
      queryClient.invalidateQueries({ queryKey: getListAdminsQueryKey() });
    } catch (e) {
      toast({
        title: "Error",
        description: "Failed to update admin.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteAdmin = async (adminId: number) => {
    try {
      await deleteAdmin({ id: adminId });
      toast({
        title: "Admin Deleted",
        description: "Admin account has been removed successfully.",
      });
      queryClient.invalidateQueries({ queryKey: getListAdminsQueryKey() });
    } catch (e: any) {
      toast({
        title: "Error",
        description: e?.message || "Failed to delete admin.",
        variant: "destructive",
      });
    }
  };

  if (isLoading) {
    return <div className="flex justify-center p-8"><Loader2 className="animate-spin text-muted-foreground w-6 h-6" /></div>;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div className="space-y-1">
            <CardTitle>Admins</CardTitle>
            <CardDescription>Manage administrators who have access to the dashboard.</CardDescription>
          </div>
          <Button onClick={handleInvite} disabled={isInviting}>
            {isInviting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
            Create Invite Link
          </Button>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border mt-4">
            <div className="grid grid-cols-5 gap-4 p-4 font-medium border-b bg-muted/50">
              <div>Name</div>
              <div>Email</div>
              <div>Role</div>
              <div>Finance Access</div>
              <div className="text-right">Actions</div>
            </div>
            <div className="divide-y">
              {admins?.map((admin) => (
                <div key={admin.id} className="grid grid-cols-5 gap-4 p-4 items-center">
                  <div className="font-medium">{admin.name}</div>
                  <div className="text-muted-foreground">{admin.email}</div>
                  <div>
                    <Badge variant={admin.role === 'super_admin' ? 'default' : 'secondary'}>
                      {admin.role}
                    </Badge>
                  </div>
                  <div>
                    <Switch
                      checked={admin.role === 'super_admin' ? true : admin.canManageFinance}
                      disabled={admin.role === 'super_admin'}
                      onCheckedChange={(checked) => handleUpdateFinanceAccess(admin.id, checked)}
                    />
                  </div>
                  <div className="text-right">
                    {admin.role !== 'super_admin' && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            title="Delete Admin"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete Admin Account</AlertDialogTitle>
                            <AlertDialogDescription>
                              Are you sure you want to remove <strong>{admin.name}</strong> ({admin.email}) from the administrators list? This action cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => handleDeleteAdmin(admin.id)}
                            >
                              Delete Admin
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </div>
              ))}
              {!admins?.length && (
                <div className="col-span-5 p-4 text-center text-muted-foreground">No admins found</div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
