import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CLIENT_CATEGORIES, type ClientCategorySelection } from '@/data/clientCategories';

interface ClientCategoryPickerProps {
  value: ClientCategorySelection;
  onChange: (value: ClientCategorySelection) => void;
  required?: boolean;
}

/** Tick one or more client categories; "Others (Specify)" opens a text box. */
export function ClientCategoryPicker({ value, onChange, required }: ClientCategoryPickerProps) {
  const toggle = (category: string, checked: boolean) => {
    const categories = checked
      ? [...value.categories, category]
      : value.categories.filter((c) => c !== category);
    onChange({ ...value, categories });
  };

  return (
    <div className="space-y-2">
      <Label>Category{required ? ' *' : ''}</Label>
      <div className="grid grid-cols-2 gap-2">
        {CLIENT_CATEGORIES.map((category) => (
          <label key={category} className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox
              checked={value.categories.includes(category)}
              onCheckedChange={(checked) => toggle(category, checked === true)}
            />
            {category}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox
            checked={value.others}
            onCheckedChange={(checked) => onChange({ ...value, others: checked === true })}
          />
          Others (Specify)
        </label>
      </div>
      {value.others && (
        <Input
          value={value.othersText}
          onChange={(e) => onChange({ ...value, othersText: e.target.value })}
          placeholder="Specify the category"
          autoFocus
        />
      )}
    </div>
  );
}
