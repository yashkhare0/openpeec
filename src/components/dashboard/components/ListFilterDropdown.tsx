import { useId, useState, type ReactNode } from "react";
import { ChevronDown, Filter } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export type ListFilterOption<T extends string = string> = {
  value: T;
  label: string;
  disabled?: boolean;
};

export type ListFilterGroup<T extends string = string> = {
  label: string;
  values: T[];
  options: Array<ListFilterOption<T>>;
  onValuesChange: (values: T[]) => void;
  selectionMode?: "multiple" | "single";
  emptyText?: string;
};

export type ListFilterAction = {
  label: string;
  icon?: ReactNode;
  meta?: string;
  onSelect: () => void;
};

type DataTableFilterDropdownProps = {
  label: string;
  groups: Array<ListFilterGroup>;
  actions?: ListFilterAction[];
  className?: string;
};

function selectedSummary(group: ListFilterGroup) {
  if (group.values.length === 0) return "All";
  if (group.values.length === 1) {
    const selected = group.options.find(
      (option) => option.value === group.values[0]
    );
    return selected?.label ?? "1 selected";
  }
  return `${group.values.length} selected`;
}

function nextValuesForOption<T extends string>(
  group: ListFilterGroup<T>,
  option: ListFilterOption<T>,
  checked: boolean
) {
  if (group.selectionMode === "single") {
    return checked ? [option.value] : [];
  }

  return checked
    ? group.values.includes(option.value)
      ? group.values
      : [...group.values, option.value]
    : group.values.filter((value) => value !== option.value);
}

function FilterCheckboxRow({
  checked,
  disabled,
  label,
  onCheckedChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <div
      className={cn(
        "hover:bg-accent/60 flex min-h-8 items-center gap-2 rounded-md px-2 py-1.5",
        disabled && "opacity-50"
      )}
    >
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(nextChecked) => {
          onCheckedChange(nextChecked === true);
        }}
      />
      <label
        htmlFor={id}
        className={cn(
          "min-w-0 flex-1 cursor-pointer truncate text-sm",
          disabled && "cursor-not-allowed"
        )}
      >
        {label}
      </label>
    </div>
  );
}

export function DataTableFilterDropdown({
  label,
  groups,
  actions = [],
  className,
}: DataTableFilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const selectedCount = groups.reduce(
    (total, group) => total + group.values.length,
    0
  );
  const hasSelection = selectedCount > 0;
  const openGroups = groups.map((group) => group.label);
  const clearAll = () => {
    groups.forEach((group) => group.onValuesChange([]));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={label}
          className={cn("min-w-[112px] justify-start", className)}
        >
          <Filter data-icon="inline-start" />
          {hasSelection
            ? `${selectedCount} filter${selectedCount === 1 ? "" : "s"}`
            : "Filters"}
          <ChevronDown data-icon="inline-end" className="ml-auto" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-sm font-medium">Filters</div>
            <div className="text-muted-foreground truncate text-xs">
              {label}
            </div>
          </div>
          {hasSelection ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2"
              onClick={clearAll}
            >
              Clear
            </Button>
          ) : null}
        </div>

        <ScrollArea className="max-h-[min(70vh,28rem)]">
          <div className="p-2">
            <Accordion
              type="multiple"
              defaultValue={openGroups}
              className="flex flex-col gap-2"
            >
              {groups.map((group) => (
                <AccordionItem
                  key={group.label}
                  value={group.label}
                  className="rounded-md border px-2 last:border-b"
                >
                  <AccordionTrigger className="py-2 hover:no-underline">
                    <span className="truncate">{group.label}</span>
                    <span className="text-muted-foreground mr-2 ml-auto max-w-28 truncate text-xs font-normal">
                      {selectedSummary(group)}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pb-2">
                    <div className="grid gap-1">
                      <FilterCheckboxRow
                        checked={group.values.length === 0}
                        label="All"
                        onCheckedChange={(checked) => {
                          if (checked) group.onValuesChange([]);
                        }}
                      />
                      {group.options.length ? (
                        group.options.map((option) => (
                          <FilterCheckboxRow
                            key={option.value}
                            checked={group.values.includes(option.value)}
                            disabled={option.disabled}
                            label={option.label}
                            onCheckedChange={(checked) => {
                              group.onValuesChange(
                                nextValuesForOption(group, option, checked)
                              );
                            }}
                          />
                        ))
                      ) : (
                        <div className="text-muted-foreground px-2 py-1.5 text-sm">
                          {group.emptyText ?? "No options"}
                        </div>
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </ScrollArea>

        {actions.length ? (
          <>
            <Separator />
            <div className="grid gap-1 p-2">
              {actions.map((action) => (
                <Button
                  key={action.label}
                  type="button"
                  variant="ghost"
                  className="h-8 justify-start px-2"
                  onClick={() => {
                    action.onSelect();
                    setOpen(false);
                  }}
                >
                  {action.icon}
                  <span className="truncate">{action.label}</span>
                  {action.meta ? (
                    <span className="text-muted-foreground ml-auto tabular-nums">
                      {action.meta}
                    </span>
                  ) : null}
                </Button>
              ))}
            </div>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function ListFilterDropdown(props: DataTableFilterDropdownProps) {
  return <DataTableFilterDropdown {...props} />;
}
