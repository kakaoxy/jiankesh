"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { AgentDrawer } from "@/components/custom/merchant/agent-drawer";
import { StoreDrawer } from "@/components/custom/merchant/store-drawer";
import type {
  MerchantAgentResponse,
  MerchantOwnerOption,
  MerchantStoreOption,
  MerchantStoreResponse,
} from "@/lib/api/merchant";

const triggerClassName = "h-[38px] shrink-0 px-3";

export function QuickCreateStoreButton({
  currentUserId,
  currentUserName,
  owners,
  lockOwner,
  disabled = false,
  onCreated,
}: {
  currentUserId: number;
  currentUserName: string;
  owners: MerchantOwnerOption[];
  lockOwner: boolean;
  disabled?: boolean;
  onCreated: (store: MerchantStoreResponse, message: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <ActionButton
        variant="secondary"
        size="sm"
        className={triggerClassName}
        aria-label="快速新建门店"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        新建
      </ActionButton>
      <StoreDrawer
        open={open}
        mode="create"
        store={null}
        owners={owners}
        lockOwner={lockOwner}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        defaultOwnerId={owners.find((owner) => owner.status === "active")?.id ?? owners[0]?.id ?? null}
        onClose={() => setOpen(false)}
        onSaved={(message, saved) => {
          if (!saved) return;
          setOpen(false);
          onCreated(saved, message);
        }}
      />
    </>
  );
}

export function QuickCreateAgentButton({
  store,
  disabled = false,
  onCreated,
}: {
  store: MerchantStoreOption | null;
  disabled?: boolean;
  onCreated: (agent: MerchantAgentResponse, message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const unavailable = disabled || store === null;

  return (
    <>
      <ActionButton
        variant="secondary"
        size="sm"
        className={triggerClassName}
        aria-label="快速添加经纪人"
        title={store === null ? "请先选择门店" : undefined}
        disabled={unavailable}
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        添加
      </ActionButton>
      <AgentDrawer
        open={open}
        mode="create"
        agent={null}
        stores={store ? [store] : []}
        defaultStoreId={store?.id ?? null}
        lockStore
        onClose={() => setOpen(false)}
        onSaved={(message, saved) => {
          if (!saved) return;
          setOpen(false);
          onCreated(saved, message);
        }}
      />
    </>
  );
}
