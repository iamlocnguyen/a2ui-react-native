import { createContext, useContext } from 'react';
import { defaultA2uiRegistry } from './registry';
import { A2uiRegistry } from './types';

const A2uiRegistryContext = createContext<A2uiRegistry>(defaultA2uiRegistry);

export interface A2uiProviderProps {
  registry?: A2uiRegistry;
  children: React.ReactNode;
}

export function A2uiProvider({ registry = defaultA2uiRegistry, children }: A2uiProviderProps) {
  return (
    <A2uiRegistryContext.Provider value={registry}>
      {children}
    </A2uiRegistryContext.Provider>
  );
}

export function useA2uiRegistry(): A2uiRegistry {
  return useContext(A2uiRegistryContext);
}
