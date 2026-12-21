"use client";

import * as React from "react";

import type { ContractToolAction, WorkspaceState } from "./contract-tool-reducer";

export type ContractToolStateValue = {
  state: WorkspaceState;
  dispatch: React.Dispatch<ContractToolAction>;
};

export const ContractToolStateContext = React.createContext<ContractToolStateValue | null>(null);

export function useContractToolState(): ContractToolStateValue {
  const value = React.useContext(ContractToolStateContext);
  if (!value) throw new Error("useContractToolState 必须在 ContractToolWorkspace 内使用");
  return value;
}
