"use client";

import { useState } from "react";

import { useToast } from "@/components/custom/toast";
import type {
  MerchantAgentResponse,
  MerchantStoreOption,
  MerchantStoreResponse,
} from "@/lib/api/merchant";

export type StoreOption = MerchantStoreOption & {
  district: string | null;
  address: string | null;
};

export type AgentOption = {
  id: number;
  store_id: number;
  name: string;
  phone: string;
};

function toStoreOption(store: MerchantStoreResponse): StoreOption {
  return {
    id: store.id,
    name: store.name,
    district: store.district,
    address: store.address,
    owner_id: store.owner_id,
    owner_name: store.owner_name,
    status: store.status,
    agent_total: store.agent_total,
    agent_active: store.agent_active,
  };
}

/**
 * 报单页快速新建门店/经纪人：把新建记录并入下拉选项，并交给调用方决定选中逻辑。
 * 停用记录不并入选项，避免用户创建后提交时才被后端拒绝。
 */
export function useQuickCreateOptions({
  stores,
  agents,
  onSelectStore,
  onSelectAgent,
}: {
  stores: StoreOption[];
  agents: AgentOption[];
  onSelectStore: (storeId: number, store: StoreOption) => void;
  onSelectAgent: (agentId: number) => void;
}) {
  const { toast } = useToast();
  const [createdStores, setCreatedStores] = useState<StoreOption[]>([]);
  const [createdAgents, setCreatedAgents] = useState<AgentOption[]>([]);
  const storeOptions = [...stores, ...createdStores];
  const agentOptions = [...agents, ...createdAgents];

  function handleStoreCreated(created: MerchantStoreResponse, message: string) {
    if (created.status !== "active") {
      toast({ title: "门店已创建", description: `${message}。门店为停用状态，未加入本次报单选择。` });
      return;
    }
    const next = toStoreOption(created);
    setCreatedStores((current) => [...current, next]);
    onSelectStore(next.id, next);
    toast({ title: "门店已创建", description: `${message}，已自动选中。` });
  }

  function handleAgentCreated(created: MerchantAgentResponse, message: string) {
    if (created.status !== "active") {
      toast({ title: "经纪人已添加", description: `${message}。经纪人为停用状态，未加入本次报单选择。` });
      return;
    }
    const next: AgentOption = {
      id: created.id,
      store_id: created.store_id,
      name: created.name,
      phone: created.phone ?? "",
    };
    setCreatedAgents((current) => [...current, next]);
    onSelectAgent(next.id);
    toast({ title: "经纪人已添加", description: `${message}，已自动选中。` });
  }

  return { storeOptions, agentOptions, handleStoreCreated, handleAgentCreated };
}
