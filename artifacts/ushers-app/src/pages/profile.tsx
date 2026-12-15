import { CompletePersonalDetails } from '@/components/complete-personal-details';
import React, { useState, useEffect, useRef } from 'react';
import {
  useGetMyUsherProfile,
  useUpdateMyUsherProfile,
  useLogout,
  useListMySkills,
  useAddMySkill,
  useDeleteMySkill,
  useListMyAvailability,
  useSetMyAvailability,
  useDeleteMyAvailability,
  getGetMyUsherProfileQueryKey,
  getListMySkillsQueryKey,
  getListMyAvailabilityQueryKey
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { clearAuthToken } from '@/lib/auth';
import { uploadToR2, getImageUrl, resolveMediaUrl } from '@/lib/uploads';
import { useLocation, Link } from 'wouter';
import { User, Phone, Mail, CreditCard, ChevronRight, LogOut, Star, CheckCircle2, Shield, Settings, Plus, X, Calendar as CalendarIcon, Pencil, Trash2, ImageIcon, Maximize2 } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { MultiSelectDropdown } from '@/components/ui/multi-select-dropdown';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { format, addDays } from 'date-fns';
import { ImageCropper } from '@/components/ui/image-cropper';

const COMMON_LANGUAGES = ['Arabic', 'English', 'French', 'German', 'Spanish', 'Italian'];

const CLOTHING_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"];
const SHOE_SIZES = Array.from({ length: 16 }, (_, i) => (35 + i).toString());
const PANTS_SIZES = Array.from({ length: 27 }, (_, i) => (28 + i).toString());

export default function Profile() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: profile, isLoading } = useGetMyUsherProfile();
  const { data: skills } = useListMySkills();
  const { data: availabilities } = useListMyAvailability({ from: format(new Date(), 'yyyy-MM-dd'), to: format(addDays(new Date(), 7), 'yyyy-MM-dd') });

  const updateMutation = useUpdateMyUsherProfile();
  const [isSavingAdditionalPhoto, setIsSavingAdditionalPhoto] = useState(false);
  const additionalPhotoInput = useRef<HTMLInputElement>(null);

  async function saveAdditionalPhoto(file: File) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      toast.error('Choose a JPEG, PNG or WebP image up to 10 MB.');
      return;
    }
    setIsSavingAdditionalPhoto(true);
    try {
      const uploaded = await uploadToR2(file, 'additionalPhoto');
      const updated = await updateMutation.mutateAsync({ data: { additionalPhotoKey: uploaded.key } });
      queryClient.setQueryData(getGetMyUsherProfileQueryKey(), updated);
      toast.success('Additional photo saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the additional photo.');
    } finally {
      setIsSavingAdditionalPhoto(false);
    }
  }
  const logoutMutation = useLogout();
  const addSkillMutation = useAddMySkill();
  const deleteSkillMutation = useDeleteMySkill();
  const setAvailMutation = useSetMyAvailability();
  const deleteAvailMutation = useDeleteMyAvailability();

  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<{
    fullName: string;
    phone: string;
    languages: string[];
    dressSize?: string | null;
    shoeSize?: string | null;
    tShirtSize?: string | null;
    shirtSize?: string | null;
    pantsSize?: string | null;
    shortsSize?: string | null;
  }>({ 
    fullName: '', 
    phone: '', 
    languages: [],
    dressSize: null,
    shoeSize: null,
    tShirtSize: null,
    shirtSize: null,
    pantsSize: null,
    shortsSize: null
  });
  const [newProfilePhoto, setNewProfilePhoto] = useState<File | null>(null);
  const [photoToCrop, setPhotoToCrop] = useState<File | null>(null);

  const SKILL_OPTIONS: Record<string, string[]> = {
    experience: ['Registration', 'Ushering', 'VIP Handling', 'Supervising', 'Customer Service', 'Scanning', 'Ticketing'],
    trait: ['Veiled', 'Non-Veiled', 'Height: 150-160cm', 'Height: 160-170cm', 'Height: 170-180cm', 'Height: 180cm+']
  };

  // Skill state
  const [newSkillType, setNewSkillType] = useState('experience');
  const [newSkillValue, setNewSkillValue] = useState(SKILL_OPTIONS['experience'][0]);
  const [showSkillDialog, setShowSkillDialog] = useState(false);

  // Availability state
  const [showAvailDialog, setShowAvailDialog] = useState(false);
  const [availDate, setAvailDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');

  useEffect(() => {
    if (profile) {
      setFormData({ 
        fullName: profile.fullName, 
        phone: profile.phone, 
        languages: profile.languages || [],
        dressSize: profile.dressSize || null,
        shoeSize: profile.shoeSize || null,
        tShirtSize: profile.tShirtSize || null,
        shirtSize: profile.shirtSize || null,
        pantsSize: profile.pantsSize || null,
        shortsSize: profile.shortsSize || null
      });
    }
  }, [profile]);

  const handleSave = async () => {
    if (!/^01[0125][0-9]{8}$/.test(formData.phone)) {
      toast.error('Please enter a valid Egyptian phone number (e.g. 01012345678)');
      return;
    }
    
    let profilePhotoUrl = undefined;
    let profilePhotoKey = undefined;
    
    if (newProfilePhoto) {
      try {
        toast.loading('Uploading photo...', { id: 'upload' });
        const res = await uploadToR2(newProfilePhoto, 'profilePhoto');
        profilePhotoUrl = res.url;
        profilePhotoKey = res.key;
        toast.dismiss('upload');
      } catch (e) {
        toast.dismiss('upload');
        toast.error('Failed to upload photo');
        return;
      }
    }

    updateMutation.mutate({ data: { ...formData, profilePhotoUrl, profilePhotoKey } }, {
      onSuccess: () => {
        toast.success('Profile updated');
        setIsEditing(false);
        setNewProfilePhoto(null);
        queryClient.invalidateQueries({ queryKey: getGetMyUsherProfileQueryKey() });
      },
      onError: (err) => toast.error(err.message || 'Update failed')
    });
  };

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSettled: () => {
        clearAuthToken();
        queryClient.removeQueries();
        setLocation('/login');
      }
    });
  };

  const handleAddSkill = () => {
    if (!newSkillValue) return;

    if (skills?.some((s: any) => s.skillType === newSkillType && s.value === newSkillValue)) {
      toast.error('You have already added this skill.');
      return;
    }

    addSkillMutation.mutate({ data: { skillType: newSkillType, value: newSkillValue } }, {
      onSuccess: () => {
        toast.success('Skill added');
        setNewSkillValue(SKILL_OPTIONS[newSkillType][0]);
        setShowSkillDialog(false);
        queryClient.invalidateQueries({ queryKey: getListMySkillsQueryKey() });
      }
    });
  };

  const handleDeleteSkill = (id: number) => {
    deleteSkillMutation.mutate({ skillId: id }, {
      onSuccess: () => {
        toast.success('Skill removed');
        queryClient.invalidateQueries({ queryKey: getListMySkillsQueryKey() });
      }
    });
  };

  const handleSetAvail = () => {
    if (!availDate || !startTime || !endTime) return;
    setAvailMutation.mutate({ data: { date: availDate, startTime, endTime } }, {
      onSuccess: () => {
        toast.success('Availability updated');
        setShowAvailDialog(false);
        setAvailDate('');
        queryClient.invalidateQueries({ queryKey: getListMyAvailabilityQueryKey() });
      },
      onError: (err: any) => {
        toast.error(err.response?.data?.error?.formErrors?.[0] || 'Failed to update availability');
      }
    });
  };

  const handleEditAvail = (av: any) => {
    setAvailDate(format(new Date(av.date), 'yyyy-MM-dd'));
    setStartTime(av.startTime);
    setEndTime(av.endTime);
    setShowAvailDialog(true);
  };

  const handleOpenAddAvail = () => {
    setAvailDate('');
    setStartTime('09:00');
    setEndTime('17:00');
    setShowAvailDialog(true);
  };

  const handleDeleteAvail = (e: React.MouseEvent, id: number) => {
    e.stopPropagation(); // prevent opening the edit dialog
    deleteAvailMutation.mutate({ id }, {
      onSuccess: () => {
        toast.success('Availability removed');
        queryClient.invalidateQueries({ queryKey: getListMyAvailabilityQueryKey() });
      }
    });
  };

  if (isLoading) {
    return (
      <div className="p-4 space-y-4">
        <Skeleton className="h-40 w-full rounded-3xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-60 w-full rounded-2xl" />
      </div>
    );
  }

  if (!profile) return null;

  const additionalPhotoUrl = getImageUrl(profile.additionalPhotoKey);

  return (
    <div className="pb-8 relative min-h-screen">
      <div className="pt-6 pb-8 px-5 relative">
        <p className="brand-meta text-secondary mb-1 relative z-10">YOUR FIELD PROFILE</p>
        <h1 className="brand-display text-4xl text-foreground mb-6 relative z-10 uppercase tracking-widest">PROFILE</h1>
      </div>

      <div className="px-5 relative z-10 space-y-5">
        <CompletePersonalDetails />
        {/* Profile Card */}
        <div className="bg-card border border-border rounded-2xl p-6 flex flex-col items-center relative overflow-hidden shadow-sm">
          <div className="w-24 h-24 rounded-full bg-muted border-4 border-background mb-4 flex items-center justify-center overflow-hidden shadow-sm relative z-10 group">
            {newProfilePhoto ? (
               <img src={URL.createObjectURL(newProfilePhoto)} alt="New Photo" className="w-full h-full object-cover" />
            ) : resolveMediaUrl(profile.profilePhotoUrl, profile.profilePhotoKey) ? (
              <img
                src={resolveMediaUrl(profile.profilePhotoUrl, profile.profilePhotoKey)}
                alt={profile.fullName}
                className="w-full h-full object-cover"
                onError={(e) => {
                  const fallback = getImageUrl(profile.profilePhotoKey);
                  if (fallback && e.currentTarget.src !== fallback && !e.currentTarget.dataset.retried) {
                    e.currentTarget.dataset.retried = '1';
                    e.currentTarget.src = fallback;
                  }
                }}
              />
            ) : (
              <User className="w-10 h-10 text-muted-foreground" />
            )}
            
            {isEditing && (
              <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                <Input 
                  type="file" 
                  accept="image/*"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      setPhotoToCrop(e.target.files[0]);
                      e.target.value = '';
                    }
                  }}
                />
                <Pencil className="w-5 h-5 text-white mb-1" />
                <span className="text-[10px] text-white font-bold tracking-widest uppercase">CHANGE</span>
              </div>
            )}
          </div>

          {isEditing ? (
            <div className="w-full space-y-3 mt-2 relative z-10">
              <Input
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="text-center font-bold text-lg rounded-xl border-border"
              />
              <Input
                value={formData.phone}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '');
                  if (val.length <= 11) {
                    setFormData({ ...formData, phone: val });
                  }
                }}
                className="text-center rounded-xl border-border"
                placeholder="Phone Number"
                type="tel"
                inputMode="numeric"
              />
              <div className="w-full">
                <MultiSelectDropdown
                  placeholder="Select Languages"
                  options={COMMON_LANGUAGES}
                  value={formData.languages}
                  onChange={(val) => setFormData({ ...formData, languages: val })}
                  allowCustom={true}
                />
              </div>
              <div className="w-full grid grid-cols-2 gap-x-2 gap-y-3 mt-3">
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">Dress Size</label>
                  <Select value={formData.dressSize || ''} onValueChange={(val) => setFormData({ ...formData, dressSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="Dress Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{CLOTHING_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">Shoe Size</label>
                  <Select value={formData.shoeSize || ''} onValueChange={(val) => setFormData({ ...formData, shoeSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="Shoe Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{SHOE_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">T-Shirt Size</label>
                  <Select value={formData.tShirtSize || ''} onValueChange={(val) => setFormData({ ...formData, tShirtSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="T-Shirt Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{CLOTHING_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">Shirt Size</label>
                  <Select value={formData.shirtSize || ''} onValueChange={(val) => setFormData({ ...formData, shirtSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="Shirt Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{CLOTHING_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">Pants Size</label>
                  <Select value={formData.pantsSize || ''} onValueChange={(val) => setFormData({ ...formData, pantsSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="Pants Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{PANTS_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-muted-foreground ml-1">Shorts Size</label>
                  <Select value={formData.shortsSize || ''} onValueChange={(val) => setFormData({ ...formData, shortsSize: val })}>
                    <SelectTrigger className="rounded-xl border-border text-sm"><SelectValue placeholder="Shorts Size" /></SelectTrigger>
                    <SelectContent className="max-h-[200px] overflow-y-auto">{PANTS_SIZES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <Button variant="outline" className="flex-1 rounded-xl text-xs font-bold tracking-widest uppercase" onClick={() => setIsEditing(false)}>CANCEL</Button>
                <Button className="flex-1 rounded-xl text-xs font-bold tracking-widest uppercase" onClick={handleSave} disabled={updateMutation.isPending}>SAVE</Button>
              </div>
            </div>
          ) : (
            <div className="relative z-10 flex flex-col items-center w-full">
              <h2 className="brand-display text-2xl uppercase tracking-wide">{profile.fullName}</h2>
              <div className="flex items-center gap-3 mt-2 mb-4">
                {profile.status === 'active' && (
                  <span className="brand-meta inline-flex items-center px-2 py-1 bg-green-500/10 text-green-600 border border-green-500/20 rounded-md">
                    <CheckCircle2 className="w-3 h-3 mr-1" /> ACTIVE
                  </span>
                )}
                {profile.status === 'pending' && (
                  <span className="brand-meta inline-flex items-center px-2 py-1 bg-yellow-500/10 text-yellow-600 border border-yellow-500/20 rounded-md">
                    <CheckCircle2 className="w-3 h-3 mr-1" /> PENDING
                  </span>
                )}
                {profile.status === 'suspended' && (
                  <span className="brand-meta inline-flex items-center px-2 py-1 bg-red-500/10 text-red-600 border border-red-500/20 rounded-md">
                    <X className="w-3 h-3 mr-1" /> SUSPENDED
                  </span>
                )}
                {profile.status === 'blacklisted' && (
                  <span className="brand-meta inline-flex items-center px-2 py-1 bg-gray-900/10 text-gray-900 dark:text-gray-400 border border-gray-900/20 rounded-md">
                    <X className="w-3 h-3 mr-1" /> BLACKLISTED
                  </span>
                )}
                {profile.status === 'declined' && (
                  <span className="brand-meta inline-flex items-center px-2 py-1 bg-red-500/10 text-red-600 border border-red-500/20 rounded-md">
                    <X className="w-3 h-3 mr-1" /> DECLINED
                  </span>
                )}
                <span className="flex items-center text-sm font-semibold text-muted-foreground border border-border px-2 py-1 bg-background rounded-md">
                  <Star className="w-4 h-4 text-secondary fill-secondary mr-1" />
                  {profile.avgRating?.toFixed(1) || 'N/A'}
                </span>
              </div>

              {/* Languages display - prominent in view mode */}
              <div className="w-full bg-muted/30 border border-border/50 rounded-xl p-3 mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold tracking-widest uppercase text-muted-foreground">Languages & Sizes</span>
                  <button
                    className="text-[10px] text-primary font-bold tracking-wider uppercase flex items-center gap-1 hover:opacity-70 transition-opacity"
                    onClick={() => {
                      setFormData({
                        fullName: profile.fullName || '',
                        phone: profile.phone || '',
                        languages: profile.languages || [],
                        dressSize: profile.dressSize || null,
                        shoeSize: profile.shoeSize || null,
                        tShirtSize: profile.tShirtSize || null,
                        shirtSize: profile.shirtSize || null,
                        pantsSize: profile.pantsSize || null,
                        shortsSize: profile.shortsSize || null
                      });
                      setIsEditing(true);
                    }}
                  >
                    <Pencil className="w-3 h-3" /> EDIT
                  </button>
                </div>
                {profile.languages && profile.languages.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {profile.languages.map((lang: string) => (
                      <span key={lang} className="text-[9px] font-bold bg-primary/10 text-primary px-2 py-1 rounded-md uppercase tracking-wider">{lang}</span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic mb-3">No languages added yet — tap Edit to add</p>
                )}
                
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {profile.dressSize && <div><span className="text-muted-foreground font-semibold">Dress:</span> {profile.dressSize}</div>}
                  {profile.shoeSize && <div><span className="text-muted-foreground font-semibold">Shoe:</span> {profile.shoeSize}</div>}
                  {profile.tShirtSize && <div><span className="text-muted-foreground font-semibold">T-Shirt:</span> {profile.tShirtSize}</div>}
                  {profile.shirtSize && <div><span className="text-muted-foreground font-semibold">Shirt:</span> {profile.shirtSize}</div>}
                  {profile.pantsSize && <div><span className="text-muted-foreground font-semibold">Pants:</span> {profile.pantsSize}</div>}
                  {profile.shortsSize && <div><span className="text-muted-foreground font-semibold">Shorts:</span> {profile.shortsSize}</div>}
                </div>
                {!profile.dressSize && !profile.shoeSize && !profile.tShirtSize && !profile.shirtSize && !profile.pantsSize && !profile.shortsSize && (
                   <p className="text-xs text-muted-foreground italic border-t border-border/50 pt-2 mt-1">No clothing sizes added yet</p>
                )}
              </div>

              <button 
                className="relative flex items-center justify-center w-full h-11 bg-primary text-primary-foreground text-xs font-bold tracking-widest uppercase rounded-xl shadow-[5px_5px_0px_hsl(165,35%,12%)] transition-all duration-300 group hover:text-transparent active:translate-x-[3px] active:translate-y-[3px] active:shadow-[2px_2px_0px_hsl(165,35%,12%)]"
                onClick={() => {
                  setFormData({
                    fullName: profile.fullName || '',
                    phone: profile.phone || '',
                    languages: profile.languages || [],
                    dressSize: profile.dressSize || null,
                    shoeSize: profile.shoeSize || null,
                    tShirtSize: profile.tShirtSize || null,
                    shirtSize: profile.shirtSize || null,
                    pantsSize: profile.pantsSize || null,
                    shortsSize: profile.shortsSize || null
                  });
                  setIsEditing(true);
                }}
              >
                <span className="transition-colors duration-300 group-hover:text-transparent">EDIT PROFILE</span>
                <Pencil className="w-4 h-4 absolute right-5 text-primary-foreground transition-all duration-300 group-hover:right-1/2 group-hover:translate-x-1/2" strokeWidth={2.5} />
              </button>
            </div>
          )}

        </div>

        <section aria-labelledby="additional-photo-heading" className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
          {additionalPhotoUrl ? (
            <Dialog>
              <DialogTrigger asChild>
                <button
                  type="button"
                  aria-label="View additional photo"
                  className="relative shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <Avatar className="h-24 w-20 rounded-xl border border-border bg-muted">
                    <AvatarImage src={additionalPhotoUrl} alt="" className="object-cover" />
                    <AvatarFallback className="rounded-none bg-muted text-muted-foreground">
                      <ImageIcon className="h-5 w-5" aria-hidden="true" />
                    </AvatarFallback>
                  </Avatar>
                  <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/65 p-1.5 text-white">
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100%-2rem)] rounded-2xl p-4">
                <DialogHeader className="pr-7 text-left">
                  <DialogTitle>Additional Photo</DialogTitle>
                  <DialogDescription className="sr-only">Full view of your additional photo</DialogDescription>
                </DialogHeader>
                <img src={additionalPhotoUrl} alt="Your additional photo" className="max-h-[65vh] w-full rounded-xl bg-muted object-contain" />
              </DialogContent>
            </Dialog>
          ) : (
            <div className="grid h-24 w-20 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/50 text-muted-foreground" aria-hidden="true">
              <ImageIcon className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0 space-y-2">
            <h2 id="additional-photo-heading" className="brand-display text-lg uppercase tracking-wide">Additional Photo</h2>
            {!additionalPhotoUrl && <p className="text-xs text-muted-foreground">Choose a different photo from your profile photo. Up to 10 MB.</p>}
            <Button type="button" variant="outline" disabled={isSavingAdditionalPhoto} onClick={() => additionalPhotoInput.current?.click()}>
              {additionalPhotoUrl ? <Pencil aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {isSavingAdditionalPhoto ? 'Saving photo…' : additionalPhotoUrl ? 'Change photo' : 'Add photo'}
            </Button>
            <input
              ref={additionalPhotoInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={isSavingAdditionalPhoto}
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void saveAdditionalPhoto(file);
              }}
            />
          </div>
        </section>

        {/* Skills */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-4 border-b border-border/50 pb-3">
            <h3 className="brand-display text-lg flex items-center gap-2 uppercase tracking-wide">
              <Settings className="w-5 h-5 text-secondary" /> SKILLS & TRAITS
            </h3>
            <Dialog open={showSkillDialog} onOpenChange={setShowSkillDialog}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-secondary rounded-xl hover:bg-secondary/10">
                  <Plus className="w-5 h-5" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[90vw] max-w-[400px] rounded-2xl border border-border p-6 bg-card">
                <DialogHeader><DialogTitle className="brand-display text-2xl uppercase tracking-wide">ADD SKILL</DialogTitle></DialogHeader>
                <div className="space-y-4 pt-4">
                  <select
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-medium focus:ring-1 focus:ring-primary outline-none"
                    value={newSkillType}
                    onChange={e => {
                      const type = e.target.value;
                      setNewSkillType(type);
                      setNewSkillValue(SKILL_OPTIONS[type][0]);
                    }}
                  >
                    <option value="experience">EXPERIENCE</option>
                    <option value="trait">PHYSICAL TRAIT</option>
                  </select>
                  <select
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-medium focus:ring-1 focus:ring-primary outline-none"
                    value={newSkillValue}
                    onChange={e => setNewSkillValue(e.target.value)}
                  >
                    {SKILL_OPTIONS[newSkillType].map(opt => (
                      <option key={opt} value={opt}>{opt.toUpperCase()}</option>
                    ))}
                  </select>
                  <Button className="w-full rounded-xl h-11 text-xs font-bold tracking-widest uppercase" onClick={handleAddSkill} disabled={addSkillMutation.isPending}>ADD</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          <div className="flex flex-wrap gap-2">
            {Array.isArray(skills) && skills.length ? skills.map(skill => (
              <span key={skill.id} className="brand-meta inline-flex items-center px-3 py-1.5 bg-background border border-border rounded-lg">
                {skill.value}
                <button onClick={() => handleDeleteSkill(skill.id)} className="ml-2 text-muted-foreground hover:text-destructive transition-colors">
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )) : (
              <p className="text-xs font-medium text-muted-foreground p-3 border border-dashed border-border text-center w-full">NO SKILLS ADDED YET.</p>
            )}
          </div>
        </div>

        {/* Availability */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-4 border-b border-border/50 pb-3">
            <h3 className="brand-display text-lg flex items-center gap-2 uppercase tracking-wide">
              <CalendarIcon className="w-5 h-5 text-secondary" /> UNAVAILABLE TIMES
            </h3>
            <Dialog open={showAvailDialog} onOpenChange={setShowAvailDialog}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-secondary rounded-xl hover:bg-secondary/10" onClick={handleOpenAddAvail}>
                  <Plus className="w-5 h-5" />
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[90vw] max-w-[400px] rounded-2xl border border-border p-6 bg-card">
                <DialogHeader><DialogTitle className="brand-display text-2xl uppercase tracking-wide">SET UNAVAILABLE TIME</DialogTitle></DialogHeader>
                <div className="space-y-4 pt-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Date</label>
                    <Input type="date" value={availDate} onChange={e => setAvailDate(e.target.value)} className="rounded-xl border-border h-11" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-bold tracking-wider text-muted-foreground uppercase">From</label>
                      <Input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className="rounded-xl border-border h-11" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-bold tracking-wider text-muted-foreground uppercase">To</label>
                      <Input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className="rounded-xl border-border h-11" />
                    </div>
                  </div>
                  <Button className="w-full rounded-xl h-11 text-xs font-bold tracking-widest uppercase" onClick={handleSetAvail} disabled={setAvailMutation.isPending}>SAVE</Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          <div className="space-y-2">
            {Array.isArray(availabilities) && availabilities.length ? availabilities.map(av => (
              <div key={av.id} className="flex justify-between items-center bg-background border border-border rounded-xl p-3 cursor-pointer hover:bg-accent/50 transition-colors" onClick={() => handleEditAvail(av)}>
                <div className="flex flex-col">
                  <span className="text-sm font-bold tracking-wide uppercase">{format(new Date(av.date), 'MMM d, yyyy')}</span>
                  <span className="text-xs text-muted-foreground font-medium">{av.startTime} - {av.endTime}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="brand-meta px-2 py-1 border rounded-md bg-destructive/10 text-destructive border-destructive/20">
                    BUSY
                  </span>
                  <button onClick={(e) => handleDeleteAvail(e, av.id)} className="text-muted-foreground hover:text-destructive p-1 rounded-md transition-colors" disabled={deleteAvailMutation.isPending}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )) : (
              <p className="text-xs font-medium text-muted-foreground p-3 border border-dashed border-border text-center w-full">NO UPCOMING BUSY TIMES DECLARED.</p>
            )}
          </div>
        </div>

        {/* Links */}
        <div className="bg-card border border-border rounded-2xl p-0 overflow-hidden shadow-sm">
          <Link href="/documents" className="flex items-center justify-between p-4 border-b border-border hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Shield className="w-5 h-5 text-muted-foreground" />
              <span className="brand-meta text-foreground">MY DOCUMENTS</span>
            </div>
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </Link>
          <Link href="/payouts" className="flex items-center justify-between p-4 border-b border-border hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <CreditCard className="w-5 h-5 text-muted-foreground" />
              <span className="brand-meta text-foreground">PAYOUT HISTORY</span>
            </div>
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </Link>
          <Link href="/ratings" className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Star className="w-5 h-5 text-muted-foreground" />
              <span className="brand-meta text-foreground">MY RATINGS</span>
            </div>
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </Link>
        </div>

        {/* Logout */}
        <Button variant="ghost" className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive h-12 rounded-xl border border-transparent hover:border-destructive/20 mt-4 text-xs font-bold tracking-widest uppercase transition-colors" onClick={handleLogout} disabled={logoutMutation.isPending}>
          <LogOut className="w-4 h-4 mr-2" />
          SIGN OUT
        </Button>

        <div className="mt-8 mb-4 flex flex-col items-center justify-center opacity-40">
          <span className="text-[9px] uppercase tracking-widest text-muted-foreground mb-1">Powered By</span>
          <img src="/powered-by.png" alt="Powered By" className="h-6 object-contain brightness-0 dark:invert" />
        </div>
      </div>

      <ImageCropper
        imageFile={photoToCrop}
        onCropComplete={(croppedFile) => {
          setNewProfilePhoto(croppedFile);
          setPhotoToCrop(null);
        }}
        onCancel={() => setPhotoToCrop(null)}
      />
    </div>
  );
}
