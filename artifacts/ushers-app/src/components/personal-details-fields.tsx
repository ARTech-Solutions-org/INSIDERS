import { z } from 'zod';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export const personalDetailsSchema = z.object({
  weight: z.coerce.number<string | number>().min(1, 'Enter a valid weight').max(500, 'Enter a valid weight'),
  bloodType: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown']),
  sosMobileNumber: z.string().trim().regex(/^\+?[0-9][0-9 ()-]{6,24}$/, 'Enter a valid family contact number'),
  fullTimeJob: z.string().trim().min(1, 'Enter your job or None').max(255),
  carAvailable: z.enum(['yes', 'no'], { error: 'Choose Yes or No' }),
  school: z.string().trim().min(1, 'Enter your school or None').max(255),
  university: z.string().trim().min(1, 'Enter your university or None').max(255),
  major: z.string().trim().min(1, 'Enter your major or None').max(255),
});

export type PersonalDetailField = keyof z.output<typeof personalDetailsSchema>;
export type PersonalDetailsDraft = Record<PersonalDetailField, string>;
export const personalDetailLabels: Record<PersonalDetailField, string> = {
  weight: 'Weight (kg)',
  bloodType: 'Blood Type',
  sosMobileNumber: 'SOS Mobile Number (Family)',
  fullTimeJob: 'Full Time Job',
  carAvailable: 'Car Available',
  school: 'School',
  university: 'University',
  major: 'Major',
};
export const personalDetailFields = Object.keys(personalDetailLabels) as PersonalDetailField[];
export const newRegistrationFields = personalDetailFields.filter(field => field !== 'university' && field !== 'major');

export function PersonalDetailsFields({ values, onChange, fields = personalDetailFields, errors = {}, disabled = false }: {
  values: Partial<PersonalDetailsDraft>;
  onChange: (field: PersonalDetailField, value: string) => void;
  fields?: PersonalDetailField[];
  errors?: Partial<Record<PersonalDetailField, string>>;
  disabled?: boolean;
}) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
    {fields.map(field => {
      const options = field === 'bloodType'
        ? ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown']
        : field === 'carAvailable' ? ['yes', 'no'] : null;
      const id = 'personal-detail-' + field;
      return <div key={field} className="space-y-2">
        <label htmlFor={id} className="text-sm font-medium">{personalDetailLabels[field]}</label>
        {options ? <Select value={values[field] || ''} onValueChange={value => onChange(field, value)} disabled={disabled}>
          <SelectTrigger id={id} aria-invalid={!!errors[field]} aria-describedby={errors[field] ? id + '-error' : undefined}>
            <SelectValue placeholder="Select an option" />
          </SelectTrigger>
          <SelectContent>{options.map(option => <SelectItem key={option} value={option}>
            {option === 'unknown' ? "I don't know" : option === 'yes' ? 'Yes' : option === 'no' ? 'No' : option}
          </SelectItem>)}</SelectContent>
        </Select> : <Input id={id} type={field === 'weight' ? 'number' : field === 'sosMobileNumber' ? 'tel' : 'text'}
          min={field === 'weight' ? 1 : undefined} max={field === 'weight' ? 500 : undefined}
          step={field === 'weight' ? '0.1' : undefined}
          maxLength={field === 'sosMobileNumber' ? 26 : field === 'weight' ? undefined : 255}
          placeholder={['fullTimeJob', 'school', 'university', 'major'].includes(field) ? 'Enter details or None' : undefined}
          value={values[field] ?? ''} onChange={event => onChange(field, event.target.value)} disabled={disabled}
          aria-invalid={!!errors[field]} aria-describedby={errors[field] ? id + '-error' : undefined} />}
        {errors[field] && <p id={id + '-error'} role="alert" className="text-xs text-destructive">{errors[field]}</p>}
      </div>;
    })}
  </div>;
}
