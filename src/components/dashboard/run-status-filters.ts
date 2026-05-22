import type { ListFilterOption } from "./components/ListFilterDropdown";

export type RunStatusFilterValue =
  | "queued"
  | "running"
  | "blocked"
  | "success"
  | "failed";

export const RUN_STATUS_FILTER_OPTIONS: Array<
  ListFilterOption<RunStatusFilterValue>
> = [
  { value: "queued", label: "Queued" },
  { value: "running", label: "Running" },
  { value: "blocked", label: "Blocked" },
  { value: "success", label: "Successful" },
  { value: "failed", label: "Failed" },
];
