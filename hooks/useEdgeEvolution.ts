import {useContext} from 'react';
import {EdgeEvolutionContext} from '@/contexts/EdgeEvolutionContext';
export function useEdgeEvolution(){const value=useContext(EdgeEvolutionContext);if(!value)throw new Error('useEdgeEvolution requires EdgeEvolutionProvider');return value;}
