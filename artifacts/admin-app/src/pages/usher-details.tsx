import { useState, useRef } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { 
  useGetUsher, 
  useUpdateUsherStatus,
  useGetUsherStats,
  useListUsherDocuments,
  useGetUsherReliabilityEvents,
  getGetUsherQueryKey,
  getListUshersQueryKey,
  getListUsherDocumentsQueryKey,
  getGetUsherReliabilityEventsQueryKey,
  useGetMe,
  useUpdateUsher,
  useGetRatingConfig
} from "@workspace/api-client-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getAuthToken } from "@/lib/auth";
import { format } from "date-fns";
import { 
  ArrowLeft, 
  User, 
  Phone, 
  Mail, 
  CreditCard, 
  Star, 
  CheckCircle, 
  XCircle, 
  Calendar, 
  ShieldAlert,
  Loader2,
  Clock,
  Award,
  FileText,
  Briefcase,
  TrendingUp,
  AlertCircle,
  Banknote,
  Ruler,
  Shirt,
  Trash2,
  KeyRound
} from "lucide-react";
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
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UsherPhotoPreview } from "@/components/usher-photo-preview";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { InstaPayModal } from "@/components/ui/instapay-modal";
import { ResetUsherPasswordDialog } from "@/components/ResetUsherPasswordDialog";

const getImageUrl = (key?: string | null) => {
  if (!key) return undefined;
  const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
  return `${baseUrl}/api/uploads/read?key=${encodeURIComponent(key)}`;
};

const uploadToR2 = async (file: File, type: string) => {
  const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
  const token = getAuthToken();
  const res = await fetch(`${baseUrl}/api/uploads/presigned-url`, {
    method: 'POST',
    credentials: 'include',
    headers: { 
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, type })
  });
  if (!res.ok) throw new Error('Failed to get upload URL');
  const { url, key } = await res.json();
  
  const uploadRes = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file
  });
  if (!uploadRes.ok) throw new Error('Failed to upload file');
  
  return { url: `${baseUrl}/api/uploads/read?key=${encodeURIComponent(key)}`, key };
};

export const useUpdateUsherDocumentStatus = () => {
  return useMutation({
    mutationFn: async ({ usherId, docId, status }: { usherId: number, docId: number, status: 'pending' | 'approved' | 'rejected' }) => {
      const token = getAuthToken();
      const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
      const res = await fetch(`${baseUrl}/api/ushers/${usherId}/documents/${docId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ status })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update document status');
      }
      return res.json();
    }
  });
};

export default function UsherDetails() {
  const [, params] = useRoute("/ushers/:id");
  const [, setLocation] = useLocation();
  const usherId = params?.id ? parseInt(params.id, 10) : 0;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isInstaPayModalOpen, setIsInstaPayModalOpen] = useState(false);
  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false);
  const [suspendUntilDate, setSuspendUntilDate] = useState("");
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const { data: me } = useGetMe();
  const isSuper = me?.type === "admin" && me?.role === "super_admin";

  const { data: usher, isLoading, isError } = useGetUsher(usherId, {
    query: { enabled: !!usherId, queryKey: getGetUsherQueryKey(usherId) as any, refetchInterval: 60_000 }
  });

  const { data: ratingConfig } = useGetRatingConfig();

  const { data: stats } = useGetUsherStats(usherId);
  const { data: documents } = useListUsherDocuments(usherId, {
    query: { 
      enabled: !!usherId,
      queryKey: getListUsherDocumentsQueryKey(usherId) as any
    }
  });
  const { data: reliabilityData } = useGetUsherReliabilityEvents(usherId, {
    query: {
      enabled: !!usherId,
      queryKey: getGetUsherReliabilityEventsQueryKey(usherId) as any
    }
  });

  const updateUsherMutation = useUpdateUsher();
  const [idFrontFile, setIdFrontFile] = useState<File | null>(null);
  const [idBackFile, setIdBackFile] = useState<File | null>(null);
  const [isUploadingId, setIsUploadingId] = useState(false);

  const handleUploadId = async () => {
    if (!idFrontFile) {
      toast({ variant: "destructive", title: "Missing Document", description: "Please select ID Front image" });
      return;
    }
    try {
      setIsUploadingId(true);
      toast({ title: "Uploading ID..." });
      
      const frontRes = await uploadToR2(idFrontFile, 'idDocumentFront');
      let backRes = null;
      if (idBackFile) {
        backRes = await uploadToR2(idBackFile, 'idDocumentBack');
      }

      await updateUsherMutation.mutateAsync({
        id: usherId,
        data: {
          nationalIdDocKey: frontRes.key,
          nationalIdDocUrl: frontRes.url,
          nationalIdDocBackKey: backRes?.key || undefined,
          nationalIdDocBackUrl: backRes?.url || undefined,
        }
      });
      
      toast({ title: "ID uploaded successfully!" });
      queryClient.invalidateQueries({ queryKey: getGetUsherQueryKey(usherId) as any });
      setIdFrontFile(null);
      setIdBackFile(null);
    } catch (e: any) {
      toast({ variant: "destructive", title: "Upload Failed", description: e.message || "Could not upload ID" });
    } finally {
      setIsUploadingId(false);
    }
  };

  const { mutate: updateStatus, isPending: isUpdating } = useUpdateUsherStatus({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetUsherQueryKey(usherId) as any });
        queryClient.invalidateQueries({ queryKey: getListUshersQueryKey() as any });
        toast({ title: "Usher status updated" });
      },
      onError: (err: any) => {
        toast({
          variant: "destructive",
          title: "Update Failed",
          description: err.message || "Failed to update status",
        });
      }
    }
  });

  const { mutate: updateDocStatus, isPending: isUpdatingDoc } = useUpdateUsherDocumentStatus();

  const handleDeleteUsher = async () => {
    try {
      setIsDeleting(true);
      const token = getAuthToken();
      const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
      const res = await fetch(`${baseUrl}/api/ushers/${usherId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete usher');
      }
      queryClient.invalidateQueries({ queryKey: getListUshersQueryKey() as any });
      toast({ title: "Usher Deleted", description: "The usher has been permanently removed." });
      setLocation('/ushers');
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Delete Failed",
        description: err?.message || "Failed to delete usher",
      });
      setIsDeleting(false);
    }
  };

  const handleUpdateDocStatus = (docId: number, status: 'approved' | 'rejected') => {
    updateDocStatus(
      { usherId, docId, status },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListUsherDocumentsQueryKey(usherId) as any });
          toast({ title: "Document status updated" });
        },
        onError: (err: any) => {
          toast({
            variant: "destructive",
            title: "Update Failed",
            description: err.message || "Failed to update document status",
          });
        }
      }
    );
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case "active":
        return <Badge className="bg-green-500/10 text-green-600 hover:bg-green-500/20 border-green-200">Active</Badge>;
      case "pending":
        return <Badge className="bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 border-amber-200">Pending</Badge>;
      case "declined":
        return <Badge className="bg-red-500/10 text-red-600 hover:bg-red-500/20 border-red-200">Declined</Badge>;
      case "suspended":
        return <Badge className="bg-red-600 text-white hover:bg-red-700 border-red-800">Suspended</Badge>;
      default:
        return <Badge variant="outline">Unknown</Badge>;
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-24" />
          <Skeleton className="h-8 w-48" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError || !usher) {
    return (
      <div className="p-8 text-center space-y-4">
        <ShieldAlert className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-xl font-bold">Usher Not Found</h2>
        <p className="text-muted-foreground text-sm">The usher profile you requested does not exist or has been removed.</p>
        <Link href="/ushers">
          <Button variant="outline" className="mt-4">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Ushers
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Bar Navigation */}
      <div className="flex items-center justify-between">
        <Link href="/ushers">
          <Button variant="outline" size="sm" className="gap-2">
            <ArrowLeft className="w-4 h-4" /> Back to Ushers
          </Button>
        </Link>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={isUpdating || isDeleting}
            onClick={() => setResetPasswordOpen(true)}
          >
            <KeyRound className="w-4 h-4 mr-1" />
            Reset Password
          </Button>
          {usher.status === "pending" && (
            <>
              <Button 
                size="sm" 
                className="bg-green-600 hover:bg-green-700 text-white" 
                disabled={isUpdating}
                onClick={() => updateStatus({ id: usher.id, data: { status: "active", version: usher.version } })}
              >
                {isUpdating ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <CheckCircle className="w-4 h-4 mr-1" />}
                Approve
              </Button>
              <Button 
                size="sm" 
                variant="destructive"
                disabled={isUpdating}
                onClick={() => updateStatus({ id: usher.id, data: { status: "declined", version: usher.version } })}
              >
                {isUpdating ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <XCircle className="w-4 h-4 mr-1" />}
                Decline
              </Button>
            </>
          )}
          {usher.status === "active" && isSuper && (
            <Button 
              size="sm" 
              variant="outline" 
              className="text-red-600 border-red-300 hover:bg-red-50"
              disabled={isUpdating}
              onClick={() => {
                if (ratingConfig?.defaultSuspensionDays) {
                  const d = new Date();
                  d.setDate(d.getDate() + ratingConfig.defaultSuspensionDays);
                  setSuspendUntilDate(d.toISOString().slice(0, 16));
                } else {
                  setSuspendUntilDate('');
                }
                setSuspendDialogOpen(true);
              }}
            >
              Suspend
            </Button>
          )}
          {usher.status === "suspended" && isSuper && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="text-orange-600 border-orange-300 hover:bg-orange-50"
                disabled={isUpdating}
                onClick={() => {
                  if (ratingConfig?.defaultSuspensionDays) {
                    const d = new Date();
                    d.setDate(d.getDate() + ratingConfig.defaultSuspensionDays);
                    setSuspendUntilDate(d.toISOString().slice(0, 16));
                  } else {
                    setSuspendUntilDate('');
                  }
                  setSuspendDialogOpen(true);
                }}
              >
                Change Duration
              </Button>
              <Button
                size="sm"
                className="bg-green-600 hover:bg-green-700 text-white"
                disabled={isUpdating}
                onClick={() => updateStatus({ id: usher.id, data: { status: "active", version: usher.version } })}
              >
                Unsuspend
              </Button>
            </>
          )}
          {usher.status === "declined" && (
            <Button 
              size="sm" 
              className="bg-green-600 hover:bg-green-700 text-white"
              disabled={isUpdating}
              onClick={() => updateStatus({ id: usher.id, data: { status: "active", version: usher.version } })}
            >
              Re-Approve
            </Button>
          )}
          {isSuper && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={isUpdating || isDeleting}
                >
                  {isDeleting ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Trash2 className="w-4 h-4 mr-1" />}
                  Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete Usher Permanently</AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to permanently delete <strong>{usher.fullName}</strong> ({usher.email})?
                    This removes their account, assignments, payouts, ratings, and uploaded files and cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    disabled={isDeleting}
                    onClick={handleDeleteUsher}
                  >
                    Delete Permanently
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      {/* Header Profile Summary */}
      <Card className="overflow-hidden">
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
            <UsherPhotoPreview
              fullName={usher.fullName}
              photoUrl={getImageUrl(usher.profilePhotoKey) || usher.profilePhotoUrl}
              avatarClassName="h-24 w-24 border-4 border-background shadow-md"
              fallbackClassName="text-2xl font-bold"
            />

            <div className="space-y-1 flex-1">
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold tracking-tight">{usher.fullName}</h1>
                {getStatusBadge(usher.status || undefined)}
              </div>
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <Calendar className="w-4 h-4" /> Registered {format(new Date(usher.createdAt), "MMMM d, yyyy")}
              </p>
            </div>

            <div className="flex sm:flex-col gap-4 text-left sm:text-right border-t sm:border-t-0 sm:border-l border-border pt-4 sm:pt-0 sm:pl-6 w-full sm:w-auto justify-between">
              <div>
                <span className="text-xs text-muted-foreground uppercase tracking-wider block font-semibold">Overall Rating</span>
                <span className="text-xl font-bold flex items-center sm:justify-end gap-1">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  {usher.avgRating?.toFixed(1) || "N/A"}
                </span>
                {usher.avgRating != null && (
                  <div className="text-[10px] text-muted-foreground mt-1 text-left sm:text-right">
                    <div>Client: {usher.clientRatingAvg?.toFixed(1) || '0.0'}</div>
                    <div>Punctual: {(usher.punctualityScore || 0).toFixed(1)}</div>
                    <div>Reliable: {(usher.reliabilityScore || 0).toFixed(1)}</div>
                  </div>
                )}
              </div>
              <div>
                <span className="text-xs text-muted-foreground uppercase tracking-wider block font-semibold">Balance</span>
                <span className="text-xl font-bold text-primary">
                  EGP {usher.balance?.toLocaleString() || 0}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Performance Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex flex-col items-start">
            <div className="w-9 h-9 rounded-full bg-green-500/10 flex items-center justify-center mb-2">
              <Briefcase className="w-4 h-4 text-green-600" />
            </div>
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Jobs Done</span>
            <span className="text-2xl font-bold mt-0.5">{(stats as any)?.jobsCompleted ?? '—'}</span>
            <span className="text-[10px] text-muted-foreground mt-1">of {(stats as any)?.totalAssigned ?? 0} assigned</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex flex-col items-start">
            <div className="w-9 h-9 rounded-full bg-amber-500/10 flex items-center justify-center mb-2">
              <Star className="w-4 h-4 text-amber-500" />
            </div>
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Avg Rating</span>
            <span className="text-2xl font-bold mt-0.5">{typeof (stats as any)?.avgRating === 'number' ? (stats as any).avgRating.toFixed(1) : '—'}</span>
            <span className="text-[10px] text-muted-foreground mt-1">{(stats as any)?.ratingCount ?? 0} rating(s)</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex flex-col items-start">
            <div className="w-9 h-9 rounded-full bg-red-500/10 flex items-center justify-center mb-2">
              <AlertCircle className="w-4 h-4 text-red-500" />
            </div>
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">No-Shows</span>
            <span className="text-2xl font-bold mt-0.5">{(stats as any)?.noShowCount ?? '—'}</span>
            <span className="text-[10px] text-muted-foreground mt-1">{(stats as any)?.cancelCount ?? 0} cancels</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex flex-col items-start">
            <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center mb-2">
              <Banknote className="w-4 h-4 text-primary" />
            </div>
            <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Total Earned</span>
            <span className="text-2xl font-bold mt-0.5">EGP {((stats as any)?.totalEarned ?? 0).toLocaleString()}</span>
            <span className="text-[10px] text-muted-foreground mt-1">lifetime credits</span>
          </CardContent>
        </Card>
      </div>

      {/* Profile Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Contact & Personal Info */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <User className="w-5 h-5 text-primary" /> Personal Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3 text-sm">
              <span className="font-medium">Additional Photo</span>
              {usher.additionalPhotoKey
                ? <UsherPhotoPreview
                    fullName={usher.fullName}
                    photoUrl={getImageUrl(usher.additionalPhotoKey)}
                    photoLabel="Additional photo"
                  />
                : <span className="text-muted-foreground">Not provided</span>}
            </div>
            <div className="flex items-center gap-3 text-sm">
              <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="font-medium">{usher.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <Phone className="w-4 h-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Phone Number</p>
                <p className="font-medium">{usher.phone}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <CreditCard className="w-4 h-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">National ID Number</p>
                <p className="font-medium">{usher.nationalIdNumber}</p>
              </div>
            </div>

            <div className="pt-2 mt-2 border-t space-y-3">
              <h4 className="text-sm font-semibold tracking-tight">Physical Attributes & Languages</h4>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">Age</p>
                  <p className="text-sm font-medium">{usher.age == null ? "Not available" : usher.age + " years"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Gender</p>
                  <p className="text-sm font-medium capitalize">{usher.gender || 'Not specified'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Height</p>
                  <p className="text-sm font-medium">{usher.height ? `${usher.height} cm` : 'Not specified'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">T-Shirt Size</p>
                  <p className="text-sm font-medium uppercase">{usher.tShirtSize || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Pants Size</p>
                  <p className="text-sm font-medium uppercase">{usher.pantsSize || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Shoe Size</p>
                  <p className="text-sm font-medium">{usher.shoeSize || 'N/A'}</p>
                </div>
              </div>

              <div className="mt-3">
                <p className="text-xs text-muted-foreground mb-1">Languages</p>
                {usher.languages && usher.languages.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {usher.languages.map((lang, idx) => (
                      <span key={idx} className="px-2 py-0.5 bg-primary/10 text-primary text-xs rounded-full">
                        {lang}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm font-medium text-muted-foreground">None specified</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4">
              {[
                ["Weight", usher.weight == null ? null : usher.weight + " kg"],
                ["Blood Type", usher.bloodType === "unknown" ? "Unknown" : usher.bloodType],
                ["SOS Mobile Number (Family)", usher.sosMobileNumber],
                ["Full Time Job", usher.fullTimeJob],
                ["Car Available", usher.carAvailable == null ? null : usher.carAvailable ? "Yes" : "No"],
                ["School", usher.school],
                ["University", usher.university],
                ["Major", usher.major],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="text-sm font-medium break-words">{value || "Not provided"}</p>
                </div>
              ))}
            </div>

            {usher.paymentMethod && (
              <div className="flex items-center gap-3 text-sm">
                <Banknote className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex items-center justify-between w-full">
                  <div>
                    <p className="text-xs text-muted-foreground">Payment Method</p>
                    <p className="font-medium uppercase">{usher.paymentMethod}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 break-all">{usher.paymentMethodDetails}</p>
                  </div>
                  {usher.paymentMethod.toLowerCase() === 'instapay' && usher.paymentMethodDetails && (
                    <Button 
                      size="sm" 
                      onClick={() => setIsInstaPayModalOpen(true)}
                      className="shrink-0"
                    >
                      Pay via InstaPay
                    </Button>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Sizes & Languages */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Ruler className="w-5 h-5 text-primary" /> Sizes & Attributes
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Height</p>
                <p className="font-medium text-sm">{usher.height ? `${usher.height} cm` : '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Gender</p>
                <p className="font-medium text-sm capitalize">{usher.gender || '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Languages</p>
                <p className="font-medium text-sm">{usher.languages ? usher.languages.join(", ") : '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">T-Shirt Size</p>
                <p className="font-medium text-sm">{usher.tShirtSize || '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Shirt Size</p>
                <p className="font-medium text-sm">{usher.shirtSize || '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Pants Size</p>
                <p className="font-medium text-sm">{usher.pantsSize || '—'}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Shorts Size</p>
                <p className="font-medium text-sm">{usher.shortsSize || '—'}</p>
              </div>
              {usher.gender === 'female' && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Dress Size</p>
                  <p className="font-medium text-sm">{usher.dressSize || '—'}</p>
                </div>
              )}
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Shoe Size</p>
                <p className="font-medium text-sm">{usher.shoeSize || '—'}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* National ID Document */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" /> National ID Document
            </CardTitle>
            <CardDescription>Verification document submitted during registration.</CardDescription>
          </CardHeader>
          <CardContent>
            {usher.nationalIdDocKey ? (
              <div className="space-y-6">
                <div className="flex flex-col gap-3">
                  <h3 className="font-semibold text-sm">ID Front</h3>
                  <a href={getImageUrl(usher.nationalIdDocKey)} target="_blank" rel="noopener noreferrer" className="block w-fit">
                    <img src={getImageUrl(usher.nationalIdDocKey)} alt="ID Front" className="w-full max-w-sm rounded-lg border shadow-sm hover:opacity-90 transition-opacity" />
                  </a>
                </div>
                {usher.nationalIdDocBackKey && (
                  <div className="flex flex-col gap-3 pt-4 border-t border-border">
                    <h3 className="font-semibold text-sm">ID Back</h3>
                    <a href={getImageUrl(usher.nationalIdDocBackKey)} target="_blank" rel="noopener noreferrer" className="block w-fit">
                      <img src={getImageUrl(usher.nationalIdDocBackKey)} alt="ID Back" className="w-full max-w-sm rounded-lg border shadow-sm hover:opacity-90 transition-opacity" />
                    </a>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center py-6 gap-4">
                <div className="text-center text-muted-foreground text-sm">
                  No National ID document uploaded.
                </div>
                <div className="w-full max-w-xs space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">ID Front (Required)</label>
                    <input 
                      type="file" 
                      accept="image/*" 
                      onChange={(e) => setIdFrontFile(e.target.files?.[0] || null)}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">ID Back (Optional)</label>
                    <input 
                      type="file" 
                      accept="image/*" 
                      onChange={(e) => setIdBackFile(e.target.files?.[0] || null)}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </div>
                  <Button 
                    className="w-full" 
                    onClick={handleUploadId} 
                    disabled={isUploadingId || !idFrontFile}
                  >
                    {isUploadingId && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    Upload ID
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Additional Documents */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" /> Additional Documents
            </CardTitle>
            <CardDescription>Extra documents uploaded by the usher.</CardDescription>
          </CardHeader>
          <CardContent>
            {!documents || documents.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground text-sm">
                No additional documents uploaded.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {documents.map((doc) => (
                  <div key={doc.id} className="border rounded-xl p-4 flex flex-col gap-3 shadow-sm bg-card hover:bg-muted/30 transition-colors">
                    <div className="flex items-start justify-between">
                      <div className="flex flex-col">
                        <span className="font-semibold">{doc.docType}</span>
                        {doc.expiryDate && (
                          <span className="text-xs text-muted-foreground mt-1">
                            Expires: {format(new Date(doc.expiryDate), "MMM d, yyyy")}
                          </span>
                        )}
                        <span className={`text-[10px] uppercase font-bold tracking-wider mt-2 px-2 py-0.5 rounded-full w-fit ${doc.status === 'approved' ? 'bg-green-100 text-green-700' : doc.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-secondary/20 text-secondary-foreground'}`}>
                          {doc.status}
                        </span>
                      </div>
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-primary" />
                      </div>
                    </div>
                    {doc.fileKey || doc.fileUrl ? (
                      <div className="flex flex-col gap-2 mt-2">
                        <a 
                          href={doc.fileKey ? getImageUrl(doc.fileKey) : doc.fileUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-sm text-primary hover:underline font-medium inline-flex items-center gap-1"
                        >
                          View Document
                        </a>
                        {doc.status === 'pending' && (
                          <div className="flex items-center gap-2 pt-1 border-t mt-1">
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="h-7 text-xs bg-green-50 text-green-700 border-green-200 hover:bg-green-100 hover:text-green-800 flex-1"
                              onClick={() => handleUpdateDocStatus(doc.id, 'approved')}
                              disabled={isUpdatingDoc}
                            >
                              Approve
                            </Button>
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="h-7 text-xs bg-red-50 text-red-700 border-red-200 hover:bg-red-100 hover:text-red-800 flex-1"
                              onClick={() => handleUpdateDocStatus(doc.id, 'rejected')}
                              disabled={isUpdatingDoc}
                            >
                              Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="mt-2 text-sm text-muted-foreground italic">No file attached</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Reliability Events */}
        {reliabilityData && (reliabilityData as any).events && (
          <Card className="md:col-span-2">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-red-500" /> Reliability Events (Last {(reliabilityData as any).windowDays} Days)
                  </CardTitle>
                  <CardDescription>Recent no-shows and late cancellations.</CardDescription>
                </div>
                {(reliabilityData as any).isFlagged && (
                  <div className="flex items-center gap-2">
                    <Badge variant="destructive" className="animate-pulse">
                      Reliability Flagged
                    </Badge>
                    {usher?.status !== 'suspended' && (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={isUpdating}
                        onClick={() => {
                          if (ratingConfig?.defaultSuspensionDays) {
                            const d = new Date();
                            d.setDate(d.getDate() + ratingConfig.defaultSuspensionDays);
                            setSuspendUntilDate(d.toISOString().slice(0, 16));
                          } else {
                            setSuspendUntilDate('');
                          }
                          setSuspendDialogOpen(true);
                        }}
                      >
                        {isUpdating ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
                        Suspend & Cancel Upcoming
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {(reliabilityData as any).events.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground text-sm">
                  No reliability events recorded in the current window.
                </div>
              ) : (
                <div className="space-y-4">
                  {(reliabilityData as any).events.map((evt: any) => (
                    <div key={evt.id} className="flex items-center justify-between p-3 border rounded-lg">
                      <div className="flex items-center gap-3">
                        <div className={`w-2 h-2 rounded-full ${evt.type === 'no_show' ? 'bg-red-500' : 'bg-amber-500'}`} />
                        <div>
                          <p className="text-sm font-medium">
                            {evt.type === 'no_show' ? 'No-Show' : 'Late Cancellation'}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Event #{evt.eventId}
                          </p>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {format(new Date(evt.occurredAt), "MMM d, yyyy h:mm a")}
                      </div>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground pt-2 border-t">
                    {(reliabilityData as any).events.length} / {(reliabilityData as any).flagThreshold} events to flag.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {usher?.paymentMethodDetails && usher.paymentMethod?.toLowerCase() === 'instapay' && (
        <InstaPayModal
          isOpen={isInstaPayModalOpen}
          onClose={() => setIsInstaPayModalOpen(false)}
          paymentLink={
            usher.paymentMethodDetails.startsWith('http') 
              ? usher.paymentMethodDetails 
              : `https://ipn.eg/S/${usher.paymentMethodDetails}`
          }
        />
      )}
      {usher && suspendDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-background border border-border rounded-2xl shadow-xl p-6 w-full max-w-sm mx-4">
            <h2 className="text-lg font-bold mb-1">
              {usher.status === 'suspended' ? 'Change Suspension Duration' : 'Suspend Account'}
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Choose a preset duration or set a custom end date. Leave blank for indefinite.
            </p>

            {/* Preset buttons */}
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Quick Select</p>
            <div className="grid grid-cols-3 gap-2 mb-4">
              {[
                { label: '1 Week', days: 7 },
                { label: '2 Weeks', days: 14 },
                { label: '1 Month', days: 30 },
                { label: '3 Months', days: 90 },
                { label: '6 Months', days: 180 },
                { label: '1 Year', days: 365 },
              ].map(({ label, days }) => {
                const d = new Date();
                d.setDate(d.getDate() + days);
                const val = d.toISOString().slice(0, 16);
                const isActive = suspendUntilDate === val;
                return (
                  <button
                    key={label}
                    className={`py-2 px-1 rounded-lg text-xs font-bold border transition-colors ${
                      isActive
                        ? 'bg-red-600 text-white border-red-600'
                        : 'border-border hover:bg-muted text-foreground'
                    }`}
                    onClick={() => setSuspendUntilDate(val)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Custom date */}
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Custom Date</p>
            <input
              type="datetime-local"
              className="w-full border border-border rounded-lg px-3 py-2 text-sm mb-5 bg-background"
              value={suspendUntilDate}
              onChange={e => setSuspendUntilDate(e.target.value)}
              min={new Date().toISOString().slice(0, 16)}
            />

            <div className="flex gap-3">
              <button
                className="flex-1 border border-border rounded-lg py-2 text-sm font-semibold hover:bg-muted transition-colors"
                onClick={() => { setSuspendDialogOpen(false); setSuspendUntilDate(''); }}
              >
                Cancel
              </button>
              <button
                className="flex-1 bg-red-600 hover:bg-red-700 text-white rounded-lg py-2 text-sm font-semibold transition-colors disabled:opacity-50"
                disabled={isUpdating}
                onClick={() => {
                  updateStatus({
                    id: usher.id,
                    data: {
                      status: 'suspended',
                      version: usher.version,
                      suspendedUntil: suspendUntilDate ? new Date(suspendUntilDate).toISOString() : null
                    }
                  });
                  setSuspendDialogOpen(false);
                  setSuspendUntilDate('');
                }}
              >
                {usher.status === 'suspended' ? 'Update Duration' : 'Confirm Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}
      {usher && (
        <ResetUsherPasswordDialog
          usher={{ id: usher.id, fullName: usher.fullName, email: usher.email }}
          open={resetPasswordOpen}
          onOpenChange={setResetPasswordOpen}
        />
      )}
    </div>
  );
}
