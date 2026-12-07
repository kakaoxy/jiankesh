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

export function toStoreOption(store: MerchantStoreResponse): StoreOption {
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

export function toAgentOption(agent: MerchantAgentResponse): AgentOption {
  return {
    id: agent.id,
    store_id: agent.store_id,
    name: agent.name,
    phone: agent.phone ?? "",
  };
}
