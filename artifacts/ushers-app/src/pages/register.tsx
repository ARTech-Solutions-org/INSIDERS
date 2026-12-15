import { PersonalDetailsFields, personalDetailsSchema, newRegistrationFields } from '@/components/personal-details-fields';
import React, { useState } from 'react';
import { useLocation, Link } from 'wouter';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Logo } from '@/components/ui/logo';
import { useRegisterUsher } from '@workspace/api-client-react';
import { setAuthToken } from '@/lib/auth';
import { uploadToR2 } from '@/lib/uploads';
import { useQueryClient } from '@tanstack/react-query';
import { getGetMeQueryKey } from '@workspace/api-client-react';
import { toast } from 'sonner';
import { UserPlus, Upload, Image as ImageIcon, ChevronDown, Info } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { MultiSelectDropdown } from '@/components/ui/multi-select-dropdown';
import { ImageCropper } from '@/components/ui/image-cropper';

const INSTAPAY_LINK_REGEX = /^https:\/\/ipn\.eg\/S\/[a-zA-Z0-9._-]+\/instapay\/[a-zA-Z0-9_-]+$/;
const INSTAPAY_EXTRACT_REGEX = /(https:\/\/ipn\.eg\/S\/[a-zA-Z0-9._-]+\/instapay\/[a-zA-Z0-9_-]+)/;
const INSTAPAY_EXAMPLE_LINK = 'https://ipn.eg/S/yourname/instapay/******';
const EGYPTIAN_MOBILE = /^01[0125][0-9]{8}$/;

function normalizeDigits(value: string) {
  return value.trim().replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) & 0xf));
}

const COMMON_LANGUAGES = [
  "Arabic",
  "English",
  "French",
  "German",
  "Spanish",
  "Italian",
  "Russian",
  "Turkish",
  "Chinese",
  "Japanese"
];
const registerSchema = z.object({
  ...personalDetailsSchema.shape,
  fullName: z.string().min(2, 'Full name is required'),
  fullNameArabic: z.string().min(2, 'Arabic full name is required'),
  gender: z.enum(['male', 'female'], { error: 'Gender is required' }),
  dateOfBirth: z.iso.date('Enter a valid date of birth.'),
  height: z.coerce.number<string | number>().int('Enter your height in whole centimeters.').min(100, 'Enter your height in centimeters (at least 100).'),
  university: personalDetailsSchema.shape.university,
  major: personalDetailsSchema.shape.major,
  languages: z.array(z.string()).min(1, 'At least one language is required'),

  shoeSize: z.string().min(1, 'Shoe size is required'),
  dressSize: z.enum(["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"]).optional(),
  shirtSize: z.string().min(1, 'Shirt size is required'),
  tShirtSize: z.string().min(1, 'T-Shirt size is required'),
  pantsSize: z.string().min(1, 'Pants size is required'),
  shortsSize: z.string().min(1, 'Shorts size is required'),

  phone: z.string().transform(normalizeDigits).pipe(z.string().regex(EGYPTIAN_MOBILE, 'Enter a valid 11-digit Egyptian mobile number.')),
  email: z.string().trim().email('Enter a valid email address.'),
  nationalIdNumber: z.string().transform(normalizeDigits).pipe(z.string().regex(/^[0-9]{14}$/, 'National ID must contain exactly 14 digits.')),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  
  paymentMethod: z.enum(['instapay', 'ewallet'], { error: 'Payment method is required' }),
  paymentMethodDetails: z.string().min(1, 'Payment details are required'),

  profilePhotoFile: z.any().refine(val => val instanceof File, 'Profile photo is required'),
  additionalPhotoFile: z.instanceof(File, { error: 'Additional photo is required' })
    .refine(file => /^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 0 && file.size <= 10 * 1024 * 1024, 'Choose a JPEG, PNG or WebP image up to 10 MB'),
  idFrontFile: z.any().refine(val => val instanceof File, 'National ID (front) is required'),
  idBackFile: z.any().refine(val => val instanceof File, 'National ID (back) is required'),
}).superRefine((data, ctx) => {
  if (data.gender === 'female' && !data.dressSize) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Dress size is required for females',
      path: ['dressSize']
    });
  }
  if (data.paymentMethod === 'instapay') {
    if (!INSTAPAY_LINK_REGEX.test(data.paymentMethodDetails.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Must be a valid InstaPay link (e.g. ${INSTAPAY_EXAMPLE_LINK})`,
        path: ['paymentMethodDetails']
      });
    }
  } else if (data.paymentMethod === 'ewallet') {
    if (!EGYPTIAN_MOBILE.test(normalizeDigits(data.paymentMethodDetails))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Must be a valid Egyptian phone number',
        path: ['paymentMethodDetails']
      });
    }
  }
});

type FormValues = z.infer<typeof registerSchema>;

const uploadFieldNames: Record<string, keyof FormValues> = {
  profilePhotoKey: 'profilePhotoFile',
  additionalPhotoKey: 'additionalPhotoFile',
  nationalIdDocKey: 'idFrontFile',
  nationalIdDocBackKey: 'idBackFile',
};

const registrationSchemaFields = registerSchema.keyof().options;

async function uploadRegistrationFile(file: File, type: string, label: string) {
  toast.loading(`Uploading ${label}…`, { id: 'upload' });
  try {
    return await uploadToR2(file, type, { registration: true });
  } catch (error) {
    const reason = error instanceof Error && error.message === 'Invalid upload type, file format, or size'
      ? 'Choose a supported file up to 10 MB.'
      : 'Check your connection and try again.';
    throw new Error(`Could not upload ${label}. ${reason}`);
  }
}


function FileUpload({ accept, onChange, placeholder }: { accept: string, onChange: (f: File | null) => void, placeholder: string }) {
  const [fileName, setFileName] = useState<string | null>(null);

  return (
    <div className="relative border border-primary-foreground/20 bg-primary-foreground/5 rounded-xl h-14 flex items-center px-4 overflow-hidden hover:bg-primary-foreground/10 transition-colors group w-full">
      <input 
        type="file" 
        accept={accept}
        className="absolute inset-0 opacity-0 cursor-pointer z-10"
        onChange={e => {
          const file = e.target.files?.[0] || null;
          onChange(file);
          setFileName(file ? file.name : null);
        }}
      />
      <Upload className="w-5 h-5 shrink-0 text-primary-foreground/60 mr-3 group-hover:text-primary-foreground transition-colors" />
      <span className="flex-1 min-w-0 text-sm text-primary-foreground/80 truncate pointer-events-none group-hover:text-primary-foreground transition-colors">
        {fileName || placeholder}
      </span>
    </div>
  );
}

export default function Register() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const registerMutation = useRegisterUsher();
  const [isUploading, setIsUploading] = useState(false);
  const [originalPhoto, setOriginalPhoto] = useState<File | null>(null);
  const [photoToCrop, setPhotoToCrop] = useState<File | null>(null);
  const [showInstaPayGuide, setShowInstaPayGuide] = useState(false);

  const form = useForm<z.input<typeof registerSchema>, unknown, z.output<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { 
      fullName: '', fullNameArabic: '', phone: '', email: '', nationalIdNumber: '', password: '', 
      paymentMethod: 'instapay', paymentMethodDetails: '',
      university: '', major: '', shoeSize: '', shirtSize: '', tShirtSize: '', pantsSize: '', shortsSize: '',
      weight: '', sosMobileNumber: '', fullTimeJob: '', school: '',
      languages: []
    }
  });
  const gender = form.watch('gender');

  const onSubmit = async (data: FormValues) => {
    try {
      setIsUploading(true);
      
      if (originalPhoto?.size === data.additionalPhotoFile.size) {
        const [original, additional] = await Promise.all([originalPhoto.arrayBuffer(), data.additionalPhotoFile.arrayBuffer()]);
        const additionalBytes = new Uint8Array(additional);
        if (new Uint8Array(original).every((byte, index) => byte === additionalBytes[index])) {
          form.setError('additionalPhotoFile', { message: 'Choose a different photo from your profile photo.' }, { shouldFocus: true });
          return;
        }
      }
      let profilePhotoUrl = '', profilePhotoKey = '';
      if (data.profilePhotoFile instanceof File) {
        const res = await uploadRegistrationFile(data.profilePhotoFile, 'profilePhoto', 'your profile photo');
        profilePhotoUrl = res.url;
        profilePhotoKey = res.key;
      }

      const additionalPhoto = await uploadRegistrationFile(data.additionalPhotoFile, 'additionalPhoto', 'your additional photo');

      let nationalIdDocUrl = '', nationalIdDocKey = '';
      if (data.idFrontFile instanceof File) {
        const res = await uploadRegistrationFile(data.idFrontFile, 'idDocumentFront', 'the front of your National ID');
        nationalIdDocUrl = res.url;
        nationalIdDocKey = res.key;
      }

      let nationalIdDocBackUrl = '', nationalIdDocBackKey = '';
      if (data.idBackFile instanceof File) {
        const res = await uploadRegistrationFile(data.idBackFile, 'idDocumentBack', 'the back of your National ID');
        nationalIdDocBackUrl = res.url;
        nationalIdDocBackKey = res.key;
      }
      
      toast.dismiss('upload');
      
      const payload = {
        fullName: data.fullName,
        fullNameArabic: data.fullNameArabic,
        phone: data.phone,
        email: data.email,
        nationalIdNumber: data.nationalIdNumber,
        password: data.password,
        paymentMethod: data.paymentMethod,
        paymentMethodDetails: data.paymentMethod === 'ewallet'
          ? normalizeDigits(data.paymentMethodDetails)
          : data.paymentMethodDetails.trim(),
        gender: data.gender,
        dateOfBirth: data.dateOfBirth,
        height: data.height,
        weight: data.weight,
        bloodType: data.bloodType,
        sosMobileNumber: data.sosMobileNumber,
        fullTimeJob: data.fullTimeJob,
        carAvailable: data.carAvailable === 'yes',
        school: data.school,
        university: data.university,
        major: data.major,
        languages: data.languages,
        shoeSize: data.shoeSize,
        shirtSize: data.shirtSize,
        tShirtSize: data.tShirtSize,
        pantsSize: data.pantsSize,
        shortsSize: data.shortsSize,
        dressSize: data.gender === 'female' ? data.dressSize : undefined,
        profilePhotoUrl,
        profilePhotoKey,
        additionalPhotoKey: additionalPhoto.key,
        nationalIdDocUrl,
        nationalIdDocKey,
        nationalIdDocBackUrl,
        nationalIdDocBackKey,
      };

      registerMutation.mutate({ data: payload }, {
        onSuccess: (res) => {
          setAuthToken(res.token);
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          toast.success('Registration submitted');
          setLocation('/pending');
        },
        onError: (err: unknown) => {
          const apiError = err as { data?: { error?: string | { fieldErrors?: Record<string, string[]> }; fieldErrors?: Record<string, string[]> }; status?: number } | null;
          const detail = apiError?.data?.error;
          const fieldErrors = apiError?.data?.fieldErrors ?? (typeof detail === 'object' && detail ? detail.fieldErrors : undefined);
          let hasFieldErrors = false;
          for (const [serverField, messages] of Object.entries(fieldErrors ?? {})) {
            const field = uploadFieldNames[serverField] ?? registrationSchemaFields.find(name => name === serverField);
            if (field && Array.isArray(messages) && typeof messages[0] === 'string') {
              form.setError(field, { type: 'server', message: messages[0] });
              hasFieldErrors = true;
            }
          }
          if (!hasFieldErrors) {
            const message = apiError?.status === 429
              ? 'Too many registration attempts. Please wait a few minutes and try again.'
              : typeof detail === 'string' && apiError?.status && apiError.status < 500
                ? detail
                : 'We could not submit your registration. Please try again.';
            form.setError('root.registration', { message });
          }
        }
      });
    } catch (error) {
      toast.dismiss('upload');
      form.setError('root.registration', {
        message: error instanceof Error ? error.message : 'Could not prepare your registration files. Please try again.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const isPending = registerMutation.isPending || isUploading;
  const { errors, submitCount } = form.formState;
  const fieldErrorMessages = submitCount
    ? [...new Set(registrationSchemaFields.map(name => errors[name]?.message).filter((message): message is string => Boolean(message)))]
    : [];

  return (
    <div className="min-h-[100dvh] flex flex-col p-5 relative overflow-hidden bg-background selection:bg-primary-foreground/30">
      <div className="flex-1 flex flex-col w-full max-w-4xl mx-auto py-8 relative z-10">
        <div className="mb-10 text-center flex flex-col items-center">
          <Logo className="h-16 w-auto mb-4" color="foreground" />
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground brand-display uppercase">Create Your Usher Profile</h1>
          <p className="text-foreground/60 mt-2">Join the floor and start accepting event requests.</p>
        </div>

        <Form {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-8 relative z-10 pb-20">
            
            <div className="grid md:grid-cols-2 gap-8">
              
              {/* Left Column */}
              <div className="space-y-8 min-w-0">
                
                {/* Profile Photo */}
                <div className="bg-primary p-6 md:p-8 rounded-3xl relative overflow-hidden text-primary-foreground shadow-sm">
                  <div className="absolute -right-4 -bottom-4 w-40 h-40 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle, currentColor 1.5px, transparent 1.5px)', backgroundSize: '12px 12px', color: 'hsl(var(--primary-foreground))', maskImage: 'radial-gradient(circle at bottom right, black, transparent 70%)', WebkitMaskImage: 'radial-gradient(circle at bottom right, black, transparent 70%)' }} />
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-4 flex items-center gap-2"><ImageIcon className="w-5 h-5 opacity-70" /> Profile Photo</h3>
                  <FormField control={form.control} name="profilePhotoFile" render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <FileUpload 
                          accept="image/jpeg, image/png" 
                          placeholder="Upload Profile Photo (Max 3MB)" 
                          onChange={(file) => {
                            if (file) {
                              setPhotoToCrop(file);
                            } else {
                              field.onChange(file);
                            }
                          }} 
                        />
                      </FormControl>
                      <FormDescription className="text-xs text-primary-foreground/60">For your ID badge and client-facing profile.</FormDescription>
                      <FormMessage className="text-red-300 text-xs" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="additionalPhotoFile" render={({ field }) => (
                    <FormItem className="mt-4">
                      <FormLabel>Additional Photo (required)</FormLabel>
                      <FormControl>
                        <Input type="file" accept="image/jpeg,image/png,image/webp" ref={field.ref}
                          className="bg-background text-foreground"
                          onChange={event => field.onChange(event.target.files?.[0])} />
                      </FormControl>
                      <FormDescription className="text-primary-foreground/80">
                        Choose a different photo of yourself. Maximum 10 MB.
                      </FormDescription>
                      <FormMessage className="text-red-300" />
                    </FormItem>
                  )} />
                </div>

                {/* Personal Information */}
                <div className="bg-primary p-6 md:p-8 rounded-3xl relative overflow-hidden text-primary-foreground shadow-sm">
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-12 bg-primary-foreground rounded-r-full opacity-50" />
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-6">Personal Information</h3>
                  <div className="space-y-4">
                    <FormField control={form.control} name="fullName" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input placeholder=" " {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-primary-foreground/60 font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-primary-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-primary-foreground/90">Full Name (English)</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="fullNameArabic" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input placeholder=" " dir="rtl" {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full text-right" /></FormControl><FormLabel className="absolute right-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-primary-foreground/60 font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-primary-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-primary-foreground/90">Full Name (Arabic)</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                    )} />
                    <div className="grid grid-cols-2 gap-4">
                      <FormField control={form.control} name="gender" render={({ field }) => (
                        <FormItem><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-primary-foreground/5 border-primary-foreground/20 text-primary-foreground rounded-xl h-14"><SelectValue placeholder="Gender" /></SelectTrigger></FormControl><SelectContent><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem></SelectContent></Select><FormMessage className="text-red-300 text-xs" /></FormItem>
                      )} />
                      <FormField control={form.control} name="dateOfBirth" render={({ field }) => (
                        <FormItem className="relative"><FormControl><Input type="date" placeholder=" " {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full [color-scheme:dark]" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-4 text-[10px] font-bold text-primary-foreground/90">Date of Birth</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                      )} />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <FormField control={form.control} name="height" render={({ field }) => (
                        <FormItem className="relative"><FormControl><Input type="number" placeholder=" " {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-primary-foreground/60 font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-primary-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-primary-foreground/90">Height (cm)</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                      )} />
                      <FormField control={form.control} name="university" render={({ field }) => (
                        <FormItem className="relative"><FormControl><Input placeholder=" " {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-primary-foreground/60 font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-primary-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-primary-foreground/90">University / College</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                      )} />
                    </div>
                    <FormField control={form.control} name="major" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input placeholder=" " {...field} className="peer bg-primary-foreground/5 border border-primary-foreground/20 text-primary-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground focus-visible:border-primary-foreground transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-primary-foreground/60 font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-primary-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-primary-foreground/90">Major / Field of Study</FormLabel><FormMessage className="text-red-300 text-xs" /></FormItem>
                    )} />
                    <div className="bg-background text-foreground rounded-xl p-4">
                      <PersonalDetailsFields fields={newRegistrationFields}
                        values={{ ...form.watch(), weight: String(form.watch('weight') ?? '') }}
                        errors={Object.fromEntries(newRegistrationFields.map(field => [field, form.formState.errors[field]?.message]))}
                        onChange={(field, value) => form.setValue(field, value, { shouldValidate: true, shouldDirty: true })} />
                    </div>
                    <FormField control={form.control} name="languages" render={({ field }) => (
                      <FormItem><FormLabel className="text-primary-foreground/80 text-sm ml-1">Languages</FormLabel><FormControl><MultiSelectDropdown placeholder="Select Languages" options={COMMON_LANGUAGES} value={field.value || []} onChange={field.onChange} variant="dark" /></FormControl><FormMessage className="text-red-300 text-xs" /></FormItem>
                    )} />
                  </div>
                </div>
              </div>

              {/* Right Column */}
              <div className="space-y-8 min-w-0">
                
                {/* Uniform Sizes */}
                <div className="bg-primary-foreground/5 border border-primary-foreground/10 p-6 md:p-8 rounded-3xl relative overflow-hidden">
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-6 text-foreground/90">Uniform Sizes</h3>
                  <div className="grid grid-cols-2 gap-4">
                    {gender === 'female' && (
                      <FormField control={form.control} name="dressSize" render={({ field }) => (
                        <FormItem className="col-span-2">
                          <FormLabel>Dress Size (required)</FormLabel>
                          <Select value={field.value ?? ''} onValueChange={field.onChange}>
                            <FormControl><SelectTrigger><SelectValue placeholder="Choose a dress size" /></SelectTrigger></FormControl>
                            <SelectContent>
                              {['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'].map(size => (
                                <SelectItem key={size} value={size}>{size}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )} />
                    )}
                    <FormField control={form.control} name="shirtSize" render={({ field }) => (
                      <FormItem><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14"><SelectValue placeholder="Shirt Size" /></SelectTrigger></FormControl><SelectContent><SelectItem value="XS">XS</SelectItem><SelectItem value="S">S</SelectItem><SelectItem value="M">M</SelectItem><SelectItem value="L">L</SelectItem><SelectItem value="XL">XL</SelectItem><SelectItem value="XXL">XXL</SelectItem></SelectContent></Select><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="tShirtSize" render={({ field }) => (
                      <FormItem><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14"><SelectValue placeholder="T-Shirt Size" /></SelectTrigger></FormControl><SelectContent><SelectItem value="XS">XS</SelectItem><SelectItem value="S">S</SelectItem><SelectItem value="M">M</SelectItem><SelectItem value="L">L</SelectItem><SelectItem value="XL">XL</SelectItem><SelectItem value="XXL">XXL</SelectItem></SelectContent></Select><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="pantsSize" render={({ field }) => (
                      <FormItem><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14"><SelectValue placeholder="Pants Size" /></SelectTrigger></FormControl><SelectContent><SelectItem value="28">28</SelectItem><SelectItem value="30">30</SelectItem><SelectItem value="32">32</SelectItem><SelectItem value="34">34</SelectItem><SelectItem value="36">36</SelectItem><SelectItem value="38">38</SelectItem><SelectItem value="40">40</SelectItem><SelectItem value="42">42</SelectItem></SelectContent></Select><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="shortsSize" render={({ field }) => (
                      <FormItem><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14"><SelectValue placeholder="Shorts Size" /></SelectTrigger></FormControl><SelectContent><SelectItem value="28">28</SelectItem><SelectItem value="30">30</SelectItem><SelectItem value="32">32</SelectItem><SelectItem value="34">34</SelectItem><SelectItem value="36">36</SelectItem><SelectItem value="38">38</SelectItem><SelectItem value="40">40</SelectItem><SelectItem value="42">42</SelectItem></SelectContent></Select><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="shoeSize" render={({ field }) => (
                      <FormItem className="col-span-2"><Select onValueChange={field.onChange} defaultValue={field.value}><FormControl><SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14"><SelectValue placeholder="Shoe Size (EU)" /></SelectTrigger></FormControl><SelectContent><SelectItem value="36">36</SelectItem><SelectItem value="37">37</SelectItem><SelectItem value="38">38</SelectItem><SelectItem value="39">39</SelectItem><SelectItem value="40">40</SelectItem><SelectItem value="41">41</SelectItem><SelectItem value="42">42</SelectItem><SelectItem value="43">43</SelectItem><SelectItem value="44">44</SelectItem><SelectItem value="45">45</SelectItem><SelectItem value="46">46</SelectItem><SelectItem value="47">47</SelectItem><SelectItem value="48">48</SelectItem><SelectItem value="49">49</SelectItem><SelectItem value="50">50</SelectItem></SelectContent></Select><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                  </div>
                </div>

                {/* ID Documents */}
                <div className="bg-primary-foreground/5 border border-primary-foreground/10 p-6 md:p-8 rounded-3xl relative overflow-hidden">
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-6 text-foreground/90">ID Documents</h3>
                  <div className="space-y-4">
                    <FormField control={form.control} name="idFrontFile" render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <div className="relative border border-border bg-background rounded-xl h-14 flex items-center px-4 overflow-hidden hover:bg-muted/50 transition-colors group w-full">
                            <input type="file" accept="image/jpeg, image/png, application/pdf" className="absolute inset-0 opacity-0 cursor-pointer z-10" onChange={e => { field.onChange(e.target.files?.[0] || null); }} />
                            <Upload className="w-5 h-5 shrink-0 text-muted-foreground mr-3 group-hover:text-foreground transition-colors" />
                            <span className="flex-1 min-w-0 text-sm text-foreground/80 truncate pointer-events-none group-hover:text-foreground transition-colors">{field.value instanceof File ? field.value.name : "Upload National ID (Front)"}</span>
                          </div>
                        </FormControl>
                        <FormMessage className="text-red-500 text-xs" />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="idBackFile" render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <div className="relative border border-border bg-background rounded-xl h-14 flex items-center px-4 overflow-hidden hover:bg-muted/50 transition-colors group w-full">
                            <input type="file" accept="image/jpeg, image/png, application/pdf" className="absolute inset-0 opacity-0 cursor-pointer z-10" onChange={e => { field.onChange(e.target.files?.[0] || null); }} />
                            <Upload className="w-5 h-5 shrink-0 text-muted-foreground mr-3 group-hover:text-foreground transition-colors" />
                            <span className="flex-1 min-w-0 text-sm text-foreground/80 truncate pointer-events-none group-hover:text-foreground transition-colors">{field.value instanceof File ? field.value.name : "Upload National ID (Back)"}</span>
                          </div>
                        </FormControl>
                        <FormMessage className="text-red-500 text-xs" />
                      </FormItem>
                    )} />
                  </div>
                </div>

                {/* Account & Contact */}
                <div className="bg-primary-foreground/5 border border-primary-foreground/10 p-6 md:p-8 rounded-3xl relative overflow-hidden">
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-6 text-foreground/90">Account & Contact</h3>
                  <div className="space-y-4">
                    <FormField control={form.control} name="nationalIdNumber" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input placeholder=" " {...field} className="peer bg-background border border-border text-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary transition-colors w-full" maxLength={14} /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-foreground/90">National ID Number</FormLabel><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="phone" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input placeholder=" " {...field} className="peer bg-background border border-border text-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-foreground/90">Phone Number</FormLabel><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="email" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input type="email" placeholder=" " {...field} className="peer bg-background border border-border text-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-foreground/90">Email Address</FormLabel><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                    <FormField control={form.control} name="password" render={({ field }) => (
                      <FormItem className="relative"><FormControl><Input type="password" placeholder=" " {...field} className="peer bg-background border border-border text-foreground rounded-xl h-14 pt-4 pb-1 px-4 outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary transition-colors w-full" /></FormControl><FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-foreground/90">Password</FormLabel><FormMessage className="text-red-500 text-xs" /></FormItem>
                    )} />
                  </div>
                </div>

                {/* Payment Method */}
                <div className="bg-primary-foreground/5 border border-primary-foreground/10 p-6 md:p-8 rounded-3xl relative overflow-hidden">
                  <h3 className="text-lg font-bold tracking-widest uppercase mb-6 text-foreground/90">Payment Details</h3>
                  <div className="space-y-4">
                    <FormField control={form.control} name="paymentMethod" render={({ field }) => (
                      <FormItem>
                        <Select
                          onValueChange={(val) => {
                            if (val !== field.value) {
                              form.setValue('paymentMethodDetails', '');
                              form.clearErrors('paymentMethodDetails');
                            }
                            field.onChange(val);
                          }}
                          defaultValue={field.value}
                        >
                          <FormControl>
                            <SelectTrigger className="bg-background border-border text-foreground rounded-xl h-14">
                              <SelectValue placeholder="Select Payment Method" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="instapay">InstaPay</SelectItem>
                            <SelectItem value="ewallet">E-Wallet (Vodafone Cash, etc.)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage className="text-red-500 text-xs" />
                      </FormItem>
                    )} />

                    <FormField control={form.control} name="paymentMethodDetails" render={({ field }) => {
                      const isInstaPay = form.watch('paymentMethod') === 'instapay';
                      return (
                        <FormItem className="mt-4">
                          <div className="relative">
                            <FormControl>
                              <Input
                                placeholder=" "
                                {...field}
                                onChange={(e) => {
                                  let val = e.target.value;
                                  if (isInstaPay) {
                                    const match = val.match(INSTAPAY_EXTRACT_REGEX);
                                    if (match) {
                                      val = match[1];
                                    } else {
                                      val = val.trimStart();
                                    }
                                  }
                                  field.onChange(val);
                                }}
                                className={`peer bg-background border border-border text-foreground rounded-xl h-14 pt-4 pb-1 px-4 ${isInstaPay ? 'pr-12' : ''} outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary transition-colors w-full`}
                              />
                            </FormControl>
                            <FormLabel className="absolute left-4 transition-all duration-300 pointer-events-none top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-medium peer-focus:top-4 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-foreground peer-[:not(:placeholder-shown)]:top-4 peer-[:not(:placeholder-shown)]:text-[10px] peer-[:not(:placeholder-shown)]:font-bold peer-[:not(:placeholder-shown)]:text-foreground/90">
                              {isInstaPay ? 'InstaPay Link' : 'Wallet Phone Number'}
                            </FormLabel>
                            {isInstaPay && (
                              <button
                                type="button"
                                onClick={() => setShowInstaPayGuide(true)}
                                aria-label="How to get your InstaPay link"
                                title="How to get your InstaPay link"
                                className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                              >
                                <Info className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                          {isInstaPay && (
                            <FormDescription className="text-xs text-muted-foreground mt-1.5 ml-1 leading-relaxed flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              <span>Format: <code className="font-mono text-foreground/80">{INSTAPAY_EXAMPLE_LINK}</code></span>
                              <button
                                type="button"
                                onClick={() => setShowInstaPayGuide(true)}
                                className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                              >
                                <Info className="w-3.5 h-3.5" /> How to get it
                              </button>
                            </FormDescription>
                          )}
                          <FormMessage className="text-red-500 text-xs" />
                        </FormItem>
                      );
                    }} />
                  </div>
                </div>

              </div>
            </div>

            <div className="flex flex-col items-center max-w-md mx-auto pt-8">
              {(fieldErrorMessages.length > 0 || errors.root?.registration?.message) && (
                <div role="alert" className="mb-4 w-full rounded-xl border border-destructive/35 bg-destructive/5 p-4 text-sm text-foreground">
                  {errors.root?.registration?.message && <p>{errors.root.registration.message}</p>}
                  {fieldErrorMessages.length > 0 && (
                    <>
                      <p className="font-semibold">Please correct the following before submitting:</p>
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        {fieldErrorMessages.map(message => <li key={message}>{message}</li>)}
                      </ul>
                    </>
                  )}
                </div>
              )}
              <Button type="submit" className="w-full h-14 bg-primary text-primary-foreground hover:bg-primary/90 rounded-2xl text-base font-bold tracking-widest uppercase shadow-xl transition-all active:scale-[0.98]" disabled={isPending}>
                {isPending ? <div className="w-5 h-5 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" /> : (
                  <>SUBMIT APPLICATION <UserPlus className="w-5 h-5 ml-2" /></>
                )}
              </Button>
              
              <p className="text-center brand-meta text-xs mt-6 text-foreground/60">
                ALREADY HAVE AN ACCOUNT?{' '}
                <Link href="/login" className="text-foreground font-bold hover:text-primary transition-colors border-b border-foreground/30 hover:border-primary pb-0.5 ml-1">
                  SIGN IN
                </Link>
              </p>
            </div>
          </form>
        </Form>
      </div>

      <ImageCropper
        imageFile={photoToCrop}
        onCropComplete={(croppedFile) => {
          setOriginalPhoto(photoToCrop);
          form.setValue('profilePhotoFile', croppedFile, { shouldValidate: true });
          setPhotoToCrop(null);
        }}
        onCancel={() => {
          setPhotoToCrop(null);
          form.setValue('profilePhotoFile', undefined as any, { shouldValidate: true });
        }}
      />

      <Dialog open={showInstaPayGuide} onOpenChange={setShowInstaPayGuide}>
        <DialogContent className="w-[92vw] max-w-md rounded-2xl border border-border p-5 bg-card">
          <DialogHeader className="text-left">
            <DialogTitle className="text-lg font-bold tracking-wide uppercase">
              How to Get Your InstaPay Link
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Open the InstaPay app, tap <strong>Link</strong> under your account, copy the link, and paste it here.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
              <span className="text-muted-foreground block mb-0.5">Accepted link format:</span>
              <code className="font-mono text-foreground break-all">{INSTAPAY_EXAMPLE_LINK}</code>
            </div>
            <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
              <img
                src="/instapay-link-guide.jpg"
                alt="InstaPay home screen pointing to the Link button"
                className="w-full max-h-[52vh] object-contain mx-auto"
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
