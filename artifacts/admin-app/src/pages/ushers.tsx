import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listUshers, getListUshersQueryKey, useUpdateUsherStatus, useGetMe } from "@workspace/api-client-react";
import { Link } from "wouter";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UsherPhotoPreview } from "@/components/usher-photo-preview";
import { Search, MoreVertical, Eye, CheckCircle, XCircle, Download, Star, Trash2, KeyRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { getAuthToken } from "@/lib/auth";
import { ResetUsherPasswordDialog, type ResetPasswordTarget } from "@/components/ResetUsherPasswordDialog";

const getImageUrl = (key?: string | null) => {
  if (!key) return undefined;
  const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
  return `${baseUrl}/api/uploads/read?key=${encodeURIComponent(key)}`;
};

export default function Ushers() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [usherToDelete, setUsherToDelete] = useState<{ id: number; fullName: string; email: string } | null>(null);
  const [usherToResetPassword, setUsherToResetPassword] = useState<ResetPasswordTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { toast } = useToast();
  const { data: me } = useGetMe();
  const isSuper = me?.type === "admin" && me?.role === "super_admin";
  
  const filters = { search: search || undefined, status: status || undefined };
  const { data: pages, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetching } = useInfiniteQuery({
    queryKey: [...getListUshersQueryKey(filters), "infinite"],
    queryFn: ({ pageParam, signal }) => listUshers({ ...filters, page: pageParam, limit: 20 }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) =>
      allPages.reduce((count, page) => count + page.data.length, 0) < lastPage.total ? allPages.length + 1 : undefined,
    refetchInterval: 60_000,
  });
  const data = {
    data: Array.from(new Map(pages?.pages.flatMap(page => page.data).map(usher => [usher.id, usher]) ?? []).values()),
    total: pages?.pages[0]?.total ?? 0,
  };

  const { mutate: updateStatus } = useUpdateUsherStatus({
    mutation: {
      onSuccess: () => {
        toast({ title: "Status updated successfully" });
        refetch();
      },
    },
  });

  const [isExporting, setIsExporting] = useState(false);

  const handleDeleteUsher = async () => {
    if (!usherToDelete) return;
    try {
      setIsDeleting(true);
      const baseUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '';
      const token = getAuthToken();
      const res = await fetch(`${baseUrl}/api/ushers/${usherToDelete.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete usher');
      }
      toast({
        title: "Usher Deleted",
        description: `${usherToDelete.fullName} has been permanently removed.`,
      });
      setUsherToDelete(null);
      refetch();
    } catch (error: any) {
      toast({
        title: "Delete failed",
        description: error?.message || "Could not delete usher",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExport = async () => {
    try {
      setIsExporting(true);
      const queryParams = new URLSearchParams();
      if (search) queryParams.append("search", search);
      if (status) queryParams.append("status", status);
      
      const baseUrl = import.meta.env.VITE_API_URL || '';
      const url = `${baseUrl}/api/ushers/export?${queryParams.toString()}`;
      
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem('artech_admin_token')}`
        }
      });
      
      if (!response.ok) throw new Error("Failed to export");
      
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `ushers_${format(new Date(), 'yyyy-MM-dd')}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(blobUrl);
      document.body.removeChild(a);
      toast({ title: "Export completed" });
    } catch (error) {
      toast({ title: "Export failed", variant: "destructive" });
    } finally {
      setIsExporting(false);
    }
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'active':
        return <Badge className="bg-green-500/10 text-green-600 hover:bg-green-500/20">Active</Badge>;
      case 'pending':
        return <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 hover:bg-amber-500/20">Pending</Badge>;
      case 'declined':
        return <Badge variant="destructive" className="bg-red-500/10 text-red-600 hover:bg-red-500/20">Declined</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6 flex flex-col h-[calc(100vh-8rem)]">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Ushers</h1>
        <p className="text-muted-foreground">Manage your staff, approve new registrations, and view performance.</p>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center flex-1 gap-2 max-w-sm">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by name, email, or phone..."
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
           <select 
             className="h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
             value={status}
             onChange={(e) => setStatus(e.target.value)}
           >
             <option value="">All Statuses</option>
             <option value="active">Active</option>
             <option value="pending">Pending</option>
             <option value="declined">Declined</option>
           </select>
           <Button variant="outline" size="sm" className="h-10 ml-2" onClick={handleExport} disabled={isExporting}>
             <Download className="w-4 h-4 mr-2" />
             Export Excel
           </Button>
        </div>
      </div>

      <div className="border rounded-md bg-card overflow-hidden flex-1 flex flex-col">
        <div className="flex-1 overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-muted/50 backdrop-blur-sm z-10">
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>National ID</TableHead>
                <TableHead>Age</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                    Loading ushers...
                  </TableCell>
                </TableRow>
              ) : data?.data?.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                    No ushers found.
                  </TableCell>
                </TableRow>
              ) : (
                data?.data?.map((usher) => (
                  <TableRow key={usher.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
<UsherPhotoPreview fullName={usher.fullName} photoUrl={getImageUrl(usher.profilePhotoKey) || usher.profilePhotoUrl} />
                        <div className="font-medium">{usher.fullName}</div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">
                        <div>{usher.phone}</div>
                        <div className="text-xs text-muted-foreground">{usher.email}</div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {usher.nationalIdNumber}
                    </TableCell>
                    <TableCell>{usher.age ?? "—"}</TableCell>
                    <TableCell>
                      {getStatusBadge(usher.status || undefined)}
                    </TableCell>
                    <TableCell>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger className="cursor-default">
                            <div className="flex items-center gap-1 bg-muted/30 px-2 py-1 rounded-md">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              <span className="font-medium text-sm">{usher.avgRating?.toFixed(1) || 'N/A'}</span>
                            </div>
                          </TooltipTrigger>
                          <TooltipContent align="center" className="text-xs p-2">
                            <div className="space-y-1">
                              <p><span className="text-muted-foreground">Client:</span> {usher.clientRatingAvg?.toFixed(1) || '0.0'}</p>
                              <p><span className="text-muted-foreground">Punctual:</span> {(usher.punctualityScore || 0).toFixed(1)}</p>
                              <p><span className="text-muted-foreground">Reliable:</span> {(usher.reliabilityScore || 0).toFixed(1)}</p>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {format(new Date(usher.createdAt), 'MMM d, yyyy')}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="h-8 w-8 p-0">
                            <span className="sr-only">Open menu</span>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Actions</DropdownMenuLabel>
                          <Link href={`/ushers/${usher.id}`}>
                            <DropdownMenuItem className="cursor-pointer">
                              <Eye className="w-4 h-4 mr-2" />
                              View Details
                            </DropdownMenuItem>
                          </Link>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() =>
                              setUsherToResetPassword({
                                id: usher.id,
                                fullName: usher.fullName,
                                email: usher.email,
                              })
                            }
                          >
                            <KeyRound className="w-4 h-4 mr-2" />
                            Reset Password
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {usher.status === 'pending' && (
                            <>
                              <DropdownMenuItem 
                                className="cursor-pointer text-green-600 focus:bg-green-50 focus:text-green-700"
                                onClick={() => updateStatus({ id: usher.id, data: { status: 'active' } })}
                              >
                                <CheckCircle className="w-4 h-4 mr-2" />
                                Approve
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                className="cursor-pointer text-red-600 focus:bg-red-50 focus:text-red-700"
                                onClick={() => updateStatus({ id: usher.id, data: { status: 'declined' } })}
                              >
                                <XCircle className="w-4 h-4 mr-2" />
                                Decline
                              </DropdownMenuItem>
                            </>
                          )}
                          {usher.status === 'active' && (
                            <DropdownMenuItem 
                              className="cursor-pointer text-amber-600 focus:bg-amber-50 focus:text-amber-700"
                              onClick={() => updateStatus({ id: usher.id, data: { status: 'pending' } })}
                            >
                              Suspend (Set Pending)
                            </DropdownMenuItem>
                          )}
                          {isSuper && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                                onClick={() =>
                                  setUsherToDelete({
                                    id: usher.id,
                                    fullName: usher.fullName,
                                    email: usher.email,
                                  })
                                }
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete Usher
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <div className="p-4 border-t border-border bg-muted/20 text-xs text-muted-foreground flex justify-between items-center">
          <span>Showing {data.data.length} of {data.total} ushers</span>
          {isError && <span role="alert">Could not load ushers. <button className="underline" onClick={() => refetch()}>Retry</button></span>}
          {hasNextPage && (
            <Button variant="outline" size="sm" onClick={() => fetchNextPage()} disabled={isFetching}>
              {isFetching ? "Loading..." : "Show more"}
            </Button>
          )}
        </div>
      </div>

      <AlertDialog open={!!usherToDelete} onOpenChange={(open) => !open && !isDeleting && setUsherToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Usher Permanently</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to permanently delete <strong>{usherToDelete?.fullName}</strong> ({usherToDelete?.email})?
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
              {isDeleting ? "Deleting..." : "Delete Permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ResetUsherPasswordDialog
        usher={usherToResetPassword}
        open={!!usherToResetPassword}
        onOpenChange={(open) => {
          if (!open) setUsherToResetPassword(null);
        }}
      />
    </div>
  );
}
