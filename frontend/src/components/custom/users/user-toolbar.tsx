"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FilterBar } from "@/components/custom/filter-bar";
import { SearchInput, Select } from "@/components/custom/form-controls";
import type { AssignableRole, DepartmentItem } from "@/lib/api/users";

export type UserFilters = {
  q: string;
  role: string;
  status: string;
  department: string;
};

const STATUS_OPTIONS = [
  { value: "", label: "全部状态" },
  { value: "active", label: "启用" },
  { value: "disabled", label: "已停用" },
  { value: "pending", label: "待激活" },
];

export function UserToolbar({
  filters,
  total,
  roles,
  departments,
  onChange,
  onReset,
}: {
  filters: UserFilters;
  total: number | null;
  roles: AssignableRole[];
  departments: DepartmentItem[];
  onChange: (patch: Partial<UserFilters>) => void;
  onReset: () => void;
}) {
  const [keyword, setKeyword] = React.useState(filters.q);
  // 外部（后退/重置）改动 q 时以「渲染期对比上一次值」的方式同步输入框，
  // 避免在 effect 里 setState 触发级联渲染。
  const [lastQuery, setLastQuery] = React.useState(filters.q);
  if (filters.q !== lastQuery) {
    setLastQuery(filters.q);
    setKeyword(filters.q);
  }
  const timer = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  function scheduleSearch(value: string) {
    setKeyword(value);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      onChange({ q: value.trim() });
    }, 300);
  }

  function submitSearch(value = keyword) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    onChange({ q: value.trim() });
  }

  const dirty =
    filters.q !== "" || filters.role !== "" || filters.status !== "" || filters.department !== "";

  return (
    <FilterBar
      count={
        <span className="text-[11px] text-text-faint">
          {total === null ? "共 — 条记录" : `共 ${total.toLocaleString("zh-CN")} 条记录`}
        </span>
      }
      className="user-toolbar"
    >
      <SearchInput
        label="搜索用户"
        value={keyword}
        placeholder="搜索姓名 / 手机号 / 工号"
        onChange={(event) => scheduleSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submitSearch();
          }
        }}
        onClear={() => {
          setKeyword("");
          submitSearch("");
        }}
        className="user-toolbar-search"
      />

      <div className="user-toolbar-role">
        <Select
          aria-label="按角色筛选"
          value={filters.role}
          onChange={(event) => onChange({ role: event.target.value })}
        >
          <option value="">全部角色</option>
          {roles.map((role) => (
            <option key={role.id} value={role.code}>
              {role.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="user-toolbar-status">
        <Select
          aria-label="按状态筛选"
          value={filters.status}
          onChange={(event) => onChange({ status: event.target.value })}
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="user-toolbar-department">
        <Select
          aria-label="按部门筛选"
          value={filters.department}
          onChange={(event) => onChange({ department: event.target.value })}
        >
          <option value="">全部部门</option>
          {departments.map((department) => (
            <option key={department.id} value={String(department.id)}>
              {department.name}
            </option>
          ))}
        </Select>
      </div>

      <ActionButton
        variant="dangerText"
        size="sm"
        onClick={onReset}
        disabled={!dirty}
        className="px-2"
      >
        <RotateCcw aria-hidden="true" className="size-3.5" />
        重置
      </ActionButton>
    </FilterBar>
  );
}
