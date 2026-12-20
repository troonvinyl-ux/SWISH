import {createContext,type ReactNode} from 'react';
import {useEdgeEvolutionController} from '@/hooks/useEdgeEvolutionController';
export const EdgeEvolutionContext=createContext<ReturnType<typeof useEdgeEvolutionController>|undefined>(undefined);
export function EdgeEvolutionProvider({children}:{children:ReactNode}){const value=useEdgeEvolutionController();return <EdgeEvolutionContext.Provider value={value}>{children}</EdgeEvolutionContext.Provider>;}
