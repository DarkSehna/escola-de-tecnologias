/**
 * ============================================================================
 * CONFIGURAÇÃO CENTRALIZADA DE FERRAMENTAS & SINCRONIZAÇÃO
 * Escola de Tecnologias — Laboratório de Tecnologias
 * ============================================================================
 */

(function (window) {
    'use strict';

    // URL do Cloudflare Worker dedicado (KV)
    const WORKER_LOCKS_API_URL = 'https://portal-locks-api.gabrielsehna.workers.dev';
    const STORAGE_KEY = 'titanTech_tool_visibility';

    // Diretriz MEC / Segurança Pedagógica: Ferramentas de IA desativadas por padrão
    const DEFAULT_BLOCKED_TOOLS = [
        'assistente-games',
        'assistente-robotica',
        'assistente-treinamento',
        'telemetria-coaching',
        'seletor-prompts'
    ];

    // Catálogo canônico das 20 ferramentas do laboratório
    const TOOLS_CATALOG = [
        // Trilha 1: Game Lab — Design
        { id: 'gerador-gdd', name: 'Gerador de GDD', track: 'design', defaultBlocked: false },
        { id: 'gerador-mapas', name: 'Gerador de Mapas', track: 'design', defaultBlocked: false },
        { id: 'montador-tilesets', name: 'Montador de Tilesets', track: 'design', defaultBlocked: false },
        { id: 'seletor-prompts', name: 'Estúdio de Prompts & ComfyUI', track: 'design', defaultBlocked: true, isAI: true },
        { id: 'binario-pixelart', name: 'Imagens Binárias & Matriz', track: 'design', defaultBlocked: false },
        { id: 'criador-timelines', name: 'Criador de Timelines', track: 'design', defaultBlocked: false },
        { id: 'feedback-jogos', name: 'Feedback de Jogos', track: 'design', defaultBlocked: false },

        // Trilha 2: Game Lab — Programação
        { id: 'lab-fisica-2d', name: 'Lab de Física 2D', track: 'programacao', defaultBlocked: false },
        { id: 'tabelas-status', name: 'Tabelas de Status & Balanceamento', track: 'programacao', defaultBlocked: false },
        { id: 'simulador-fsm', name: 'Simulador FSM', track: 'programacao', defaultBlocked: false },
        { id: 'assistente-games', name: 'Assistente IA - Games', track: 'programacao', defaultBlocked: true, isAI: true },

        // Trilha 3: Robótica
        { id: 'simulador-ohm', name: 'Lei de Ohm', track: 'robotica', defaultBlocked: false },
        { id: 'simulador-giro-robotico', name: 'Giro de Robô 2D', track: 'robotica', defaultBlocked: false },
        { id: 'hacker-lockpicking', name: 'Hacker Lockpicking', track: 'robotica', defaultBlocked: false },
        { id: 'assistente-robotica', name: 'Assistente IA - Robótica', track: 'robotica', defaultBlocked: true, isAI: true },

        // Trilha 4: Treinamento Robótica
        { id: 'obr-placar-treino', name: 'OBR Placar Treino', track: 'treinamento', defaultBlocked: false },
        { id: 'simulador-seguidor-linha', name: 'Seguidor de Linha (PID)', track: 'treinamento', defaultBlocked: false },
        { id: 'telemetria-coaching', name: 'Telemetria & Coaching (IA)', track: 'treinamento', defaultBlocked: true, isAI: true },
        { id: 'prancheta-fll', name: 'Prancheta de Táticas FLL', track: 'treinamento', defaultBlocked: false },
        { id: 'assistente-treinamento', name: 'Assistente IA - Treinamento', track: 'treinamento', defaultBlocked: true, isAI: true }
    ];

    /**
     * Retorna a visibilidade efetiva de uma ferramenta considerando o estado recebido
     * e as diretrizes de segurança (Default-Off para IA quando indefinido).
     */
    function getEffectiveVisibility(toolId, state) {
        if (state && typeof state[toolId] === 'boolean') {
            return state[toolId];
        }
        if (DEFAULT_BLOCKED_TOOLS.includes(toolId)) {
            return false;
        }
        return true;
    }

    /**
     * Lê o estado local armazenado no localStorage
     */
    function getLocalVisibilityState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    /**
     * Grava o estado no localStorage e dispara notificação local
     */
    function saveLocalVisibilityState(state) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            window.dispatchEvent(new CustomEvent('titanTech_visibility_updated', { detail: state }));
        } catch (e) {
            console.error('Erro ao salvar visibilidade local:', e);
        }
    }

    /**
     * Busca o estado de visibilidade atualizado do Worker (KV)
     */
    async function fetchRemoteVisibility() {
        try {
            const response = await fetch(`${WORKER_LOCKS_API_URL}/api/tools-visibility`, {
                method: 'GET',
                cache: 'no-store',
                headers: { 'Accept': 'application/json' }
            });

            if (!response.ok) {
                throw new Error(`Worker HTTP ${response.status}`);
            }

            const data = await response.json();
            const state = data.visibilityState || data.tools || null;

            if (state && typeof state === 'object') {
                saveLocalVisibilityState(state);
                return { success: true, state, updatedAt: data.updatedAt, updatedBy: data.updatedBy };
            }
        } catch (err) {
            console.warn('[TitanTechConfig] Falha ao sincronizar com Worker. Usando estado local:', err);
        }
        return { success: false, state: getLocalVisibilityState() };
    }

    // Exportação Global
    window.TitanTechConfig = {
        WORKER_LOCKS_API_URL,
        STORAGE_KEY,
        DEFAULT_BLOCKED_TOOLS,
        TOOLS_CATALOG,
        getEffectiveVisibility,
        getLocalVisibilityState,
        saveLocalVisibilityState,
        fetchRemoteVisibility
    };
})(window);
