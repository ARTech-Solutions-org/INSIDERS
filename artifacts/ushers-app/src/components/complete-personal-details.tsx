import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetMyUsherProfileQueryKey, useGetMyUsherProfile, useUpdateMyUsherProfile, type UsherProfile } from '@workspace/api-client-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PersonalDetailsFields, personalDetailsSchema, personalDetailFields, type PersonalDetailField, type PersonalDetailsDraft } from './personal-details-fields';

function PersonalDetailsForm({ profile }: { profile: UsherProfile }) {
  const queryClient = useQueryClient();
  const mutation = useUpdateMyUsherProfile();
  const [values, setValues] = useState<PersonalDetailsDraft>(() => Object.fromEntries(personalDetailFields.map(field => [field,
    field === 'carAvailable' ? profile.carAvailable == null ? '' : profile.carAvailable ? 'yes' : 'no' : String(profile[field] ?? ''),
  ])) as PersonalDetailsDraft);
  const [errors, setErrors] = useState<Partial<Record<PersonalDetailField, string>>>({});
  const missing = personalDetailFields.filter(field => profile[field] == null || String(profile[field]).trim() === '');
  if (missing.length === 0) return null;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = personalDetailsSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map(issue => [issue.path[0], issue.message])));
      return;
    }
    setErrors({});
    try {
      const data = Object.fromEntries(missing.map(field => [field,
        field === 'carAvailable' ? parsed.data.carAvailable === 'yes' : parsed.data[field],
      ]));
      const updated = await mutation.mutateAsync({ data });
      queryClient.setQueryData(getGetMyUsherProfileQueryKey(), updated);
      await queryClient.invalidateQueries({ queryKey: getGetMyUsherProfileQueryKey() });
      toast.success('Your details have been saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save your details. Please try again.');
    }
  };

  return <form onSubmit={save} className="bg-card border border-border rounded-2xl p-5 space-y-4 text-left">
    <h2 className="brand-display text-xl uppercase">Complete your details</h2>
    <p className="text-sm text-muted-foreground">Add the missing information for the admin team. Enter None for work or education that does not apply.</p>
    <PersonalDetailsFields fields={missing} values={values} errors={errors} disabled={mutation.isPending}
      onChange={(field, value) => setValues(current => ({ ...current, [field]: value }))} />
    <Button type="submit" className="w-full" disabled={mutation.isPending}>{mutation.isPending ? 'Saving...' : 'Save details'}</Button>
  </form>;
}

export function CompletePersonalDetails() {
  const { data: profile } = useGetMyUsherProfile();
  return profile ? <PersonalDetailsForm key={profile.id} profile={profile} /> : null;
}
