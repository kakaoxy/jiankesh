"use client";

import { useState } from "react";

import { useToast } from "@/components/custom/toast";
import type { MerchantAgentResponse, MerchantStoreResponse } from "@/lib/api/merchant";
import {
  toAgentOption,
  toStoreOption,
  type AgentOption,
  type StoreOption,
} from "@/lib/orders/store-options";

export type { AgentOption, StoreOption } from "@/lib/orders/store-options";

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
    const next = toAgentOption(created);
    setCreatedAgents((current) => [...current, next]);
    onSelectAgent(next.id);
    toast({ title: "经纪人已添加", description: `${message}，已自动选中。` });
  }

  return { storeOptions, agentOptions, handleStoreCreated, handleAgentCreated };
}
