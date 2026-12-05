import {
  WorkflowEventName,
  WorkflowStateName,
} from './workflow-definition.model.js';

export interface TransitionLog {
  id: string; // Identificador único de este registro de historial
  instanceId: string; // A qué instancia/trámite corresponde el movimiento
  fromState: WorkflowStateName; // Estado en el que estaba antes de la transición
  toState: WorkflowStateName; // Estado nuevo al que pasó
  event: WorkflowEventName; // Evento que disparó el cambio (ej. "APPROVE")
  payload: Record<string, unknown>; // Datos enviados junto con el evento en ese instante
  timestamp: string; // Momento exacto en que se ejecutó la transición (ISO string)
}
