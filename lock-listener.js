/**
 * ============================================================================
 * TITANTECH LOCK LISTENER (Sincronização em Tempo Real)
 * Escola de Tecnologias — Laboratório de Tecnologias
 * ============================================================================
 */

(function () {
    'use strict';

    const WORKER_LOCKS_API_URL = 'https://portal-locks-api.gabrielsehna.workers.dev';
    const STORAGE_KEY = 'titanTech_tool_visibility';

    // Lista de ferramentas de IA / Prompts (MEC: Bloqueadas por padrão)
    const DEFAULT_BLOCKED_TOOLS = [
        'assistente-games',
        'assistente-robotica',
        'assistente-treinamento',
        'telemetria-coaching',
        'seletor-prompts'
    ];

    // 1. Identifica a pasta da ferramenta a partir do caminho do arquivo
    const pathParts = window.location.pathname.split('/');
    let folder = '';
    for (let i = pathParts.length - 1; i >= 0; i--) {
        const part = pathParts[i];
        if (part && !part.endsWith('.html')) {
            folder = part;
            break;
        }
    }

    let toolId = folder;

    // Resolução inteligente para o Assistente IA multiárea (?area=games|robotica|treinamento)
    if (folder === 'assistente-ia') {
        const searchParams = new URLSearchParams(window.location.search);
        const areaParam = (searchParams.get('area') || '').toLowerCase().trim();

        if (areaParam === 'games') {
            toolId = 'assistente-games';
        } else if (areaParam === 'robotica') {
            toolId = 'assistente-robotica';
        } else if (areaParam === 'treinamento') {
            toolId = 'assistente-treinamento';
        } else {
            // Se nenhuma área foi passada, assume assistente-games como identificador base
            toolId = 'assistente-games';
        }
    }

    if (!toolId) return;

    // 2. Criação do overlay de bloqueio (se ainda não existir)
    let lockOverlay = document.getElementById('teacher-lock-overlay');
    if (!lockOverlay) {
        lockOverlay = document.createElement('div');
        lockOverlay.id = 'teacher-lock-overlay';
        lockOverlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(7, 10, 19, 0.96);
            backdrop-filter: blur(14px);
            -webkit-backdrop-filter: blur(14px);
            z-index: 999999;
            display: none;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            color: #ffffff;
            font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            text-align: center;
            padding: 2rem;
            transition: opacity 0.3s ease;
        `;

        lockOverlay.innerHTML = `
            <div style="background: rgba(17, 24, 39, 0.85); border: 1px solid rgba(234, 179, 8, 0.3); padding: 3.5rem 2.5rem; border-radius: 28px; max-width: 500px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), 0 0 40px rgba(234, 179, 8, 0.15); backdrop-filter: blur(20px);">
                <div style="font-size: 4.5rem; margin-bottom: 1.5rem; animation: lockPulse 2s infinite; display: inline-block;">🔒</div>
                <h2 style="font-size: 1.75rem; font-weight: 800; color: #eab308; margin-bottom: 1rem; text-transform: uppercase; letter-spacing: 0.05em;">Modo Explicação</h2>
                <p style="color: #9ca3af; font-size: 1.05rem; line-height: 1.6; margin-bottom: 2rem;">
                    O mentor pausou as atividades deste simulador neste momento. Preste atenção na explicação do professor na lousa!
                </p>
                <div style="display: inline-block; background: rgba(255, 255, 255, 0.06); padding: 0.6rem 1.2rem; border-radius: 10px; font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; color: #9ca3af; text-transform: uppercase; border: 1px solid rgba(255, 255, 255, 0.08);">
                    Acesso Temporariamente Suspenso
                </div>
            </div>
            <style>
                @keyframes lockPulse {
                    0% { transform: scale(1); filter: drop-shadow(0 0 2px rgba(234,179,8,0.3)); }
                    50% { transform: scale(1.1); filter: drop-shadow(0 0 16px rgba(234,179,8,0.7)); }
                    100% { transform: scale(1); filter: drop-shadow(0 0 2px rgba(234,179,8,0.3)); }
                }
            </style>
        `;

        // Insere assim que o body estiver disponível
        if (document.body) {
            document.body.appendChild(lockOverlay);
        } else {
            document.addEventListener('DOMContentLoaded', () => {
                document.body.appendChild(lockOverlay);
            });
        }
    }

    /**
     * Determina se a ferramenta está liberada ou bloqueada
     */
    function isToolVisible(visibilityState) {
        if (visibilityState && typeof visibilityState[toolId] === 'boolean') {
            return visibilityState[toolId];
        }
        // Se indefinido ou primeiro acesso sem rede, aplica regra Default-Off para IAs
        if (DEFAULT_BLOCKED_TOOLS.includes(toolId)) {
            return false;
        }
        return true;
    }

    /**
     * Aplica o estado visual de bloqueio
     */
    function applyLockState(visibilityState) {
        const visible = isToolVisible(visibilityState);
        if (!visible) {
            lockOverlay.style.display = 'flex';
        } else {
            lockOverlay.style.display = 'none';
        }
    }

    /**
     * Consulta o estado salvo no cache local (Zero Latência)
     */
    function checkLocalVisibility() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            const state = saved ? JSON.parse(saved) : {};
            applyLockState(state);
        } catch (e) {
            // Em caso de falha de leitura, bloqueia se for IA
            applyLockState({});
        }
    }

    /**
     * Sincroniza com o Cloudflare Worker
     */
    async function syncWithWorker() {
        try {
            const res = await fetch(`${WORKER_LOCKS_API_URL}/api/tools-visibility`, {
                method: 'GET',
                cache: 'no-store',
                headers: { 'Accept': 'application/json' }
            });

            if (res.ok) {
                const data = await res.json();
                const state = data.visibilityState || data.tools || {};
                localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
                applyLockState(state);
            }
        } catch (err) {
            // Mantém o estado atual sem interromper o usuário se falhar rede
        }
    }

    // 1. Verificação síncrona imediata contra cache/default
    checkLocalVisibility();

    // 2. Consulta a nuvem logo no carregamento
    syncWithWorker();

    // 3. Ouvintes de eventos em tempo real
    window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) {
            checkLocalVisibility();
        }
    });

    window.addEventListener('titanTech_visibility_updated', (e) => {
        if (e.detail) applyLockState(e.detail);
    });

    // Ao focar na janela do navegador (aluno volta para a aba)
    window.addEventListener('focus', () => {
        syncWithWorker();
    });

    // Polling a cada 15 segundos para refletir alterações feitas pelo professor
    setInterval(syncWithWorker, 15000);
})();
