import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetUsherQueryKey, useResetUsherPassword } from "@workspace/api-client-react";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, RefreshCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

export interface ResetPasswordTarget {
  id: number;
  fullName: string;
  email: string;
}

interface ResetUsherPasswordDialogProps {
  usher: ResetPasswordTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*_-+=";
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function generateStrongPassword(length = 12): string {
  const chars = [
    UPPER[randomIndex(UPPER.length)],
    LOWER[randomIndex(LOWER.length)],
    DIGITS[randomIndex(DIGITS.length)],
    SYMBOLS[randomIndex(SYMBOLS.length)],
  ];
  for (let i = chars.length; i < length; i++) {
    chars.push(ALL_CHARS[randomIndex(ALL_CHARS.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function ResetUsherPasswordDialog({
  usher,
  open,
  onOpenChange,
}: ResetUsherPasswordDialogProps) {
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { mutateAsync: resetPassword, isPending } = useResetUsherPassword();

  useEffect(() => {
    if (!open) {
      setNewPassword("");
      setShowPassword(false);
      setCopied(false);
    }
  }, [open]);

  const trimmedLength = newPassword.length;
  const isLengthValid = trimmedLength >= 8 && trimmedLength <= 128;

  const handleGenerate = () => {
    setNewPassword(generateStrongPassword(12));
    setShowPassword(true);
    setCopied(false);
  };

  const handleCopy = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopied(true);
      toast({ title: "Password copied to clipboard" });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: "Unable to access clipboard. Please copy the password manually.",
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usher || !isLengthValid || isPending) return;

    try {
      await resetPassword({ id: usher.id, data: { newPassword } });
      await queryClient.invalidateQueries({ queryKey: getGetUsherQueryKey(usher.id) as any });
      toast({
        title: "Password Reset",
        description: `Password updated for ${usher.fullName}.`,
      });
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Reset Failed",
        description: err?.message || "Could not reset usher password.",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="brand-card bg-card border-card-border sm:max-w-md">
        <DialogHeader>
          <p className="brand-meta text-muted-foreground">
            ACCOUNT SECURITY <span className="brand-slashes">///</span>
          </p>
          <DialogTitle className="flex items-center gap-2 text-2xl">
            <KeyRound className="h-5 w-5 text-primary" />
            Reset Usher Password
          </DialogTitle>
          <DialogDescription>
            {usher ? (
              <>
                Set a new login password for <strong className="text-foreground">{usher.fullName}</strong>{" "}
                (<span className="font-mono text-xs">{usher.email}</span>).
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="reset-usher-password-input" className="brand-meta text-muted-foreground">
                New Password
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs gap-1.5"
                onClick={handleGenerate}
                disabled={isPending}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Generate Password
              </Button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Input
                  id="reset-usher-password-input"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (copied) setCopied(false);
                  }}
                  placeholder="Minimum 8 characters"
                  autoComplete="new-password"
                  disabled={isPending}
                  className="pr-10 bg-background font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  disabled={isPending}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10 shrink-0"
                onClick={handleCopy}
                disabled={!newPassword || isPending}
                title="Copy password"
                aria-label="Copy password"
              >
                {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>

            <p
              className={`text-xs ${
                newPassword.length > 0 && !isLengthValid
                  ? "text-destructive font-medium"
                  : "text-muted-foreground"
              }`}
            >
              {newPassword.length > 128
                ? "Password cannot exceed 128 characters."
                : "Must be at least 8 characters. Copy and share it securely with the usher."}
            </p>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!isLengthValid || isPending}>
              {isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Resetting...
                </>
              ) : (
                "Reset Password"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
