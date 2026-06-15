
import { useCallback, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { LBAlgo, NodeMetrics } from '../types';
import { LoadBalancerEngine } from '../lib/lbEngine';

const CONTROL_PREFIX = '/__control/';

export function useGatewayLoadBalancer(initialServers: NodeMetrics[]) {
    const engineRef = useRef<LoadBalancerEngine | null>(null);
    if (engineRef.current === null) {
        engineRef.current = new LoadBalancerEngine(initialServers);
    }
    const engine = engineRef.current;

    const [servers, setServers] = useState<NodeMetrics[]>(() => engine.getServers());
    const [activeStrategy, setActiveStrategyState] = useState<LBAlgo>('least-connections');


    const strategyRef = useRef<LBAlgo>('least-connections');

    const setActiveStrategy: Dispatch<SetStateAction<LBAlgo>> = useCallback(action => {
        setActiveStrategyState(prev => {
            const next =
                typeof action === 'function' ? (action as (p: LBAlgo) => LBAlgo)(prev) : action;
            strategyRef.current = next;
            return next;
        });
    }, []);

    const routeRequest = useCallback(
        async (path: string, payloadKey = 'default_user'): Promise<NodeMetrics> => {
            if (path.startsWith(CONTROL_PREFIX)) {
                const [action, nodeId] = path.slice(CONTROL_PREFIX.length).split('/');
                let affected: NodeMetrics | null = null;

                if (action === 'offline' || action === 'online' || action === 'degraded') {
                    affected = engine.setNodeStatus(nodeId, action);
                } else if (action === 'toggle') {
                    affected = engine.toggleNode(nodeId);
                } else if (action === 'reset') {
                    engine.reset();
                    affected = engine.getServers()[0] ?? null;
                }

                setServers(engine.getServers());
                if (!affected) {
                    throw new Error(`400 Bad Request: unknown control path "${path}".`);
                }
                return affected;
            }


            const result = engine.route(strategyRef.current, payloadKey);
            setServers(engine.getServers());
            return result.node;
        },
        [engine]
    );

    return { servers, activeStrategy, setActiveStrategy, routeRequest };
}