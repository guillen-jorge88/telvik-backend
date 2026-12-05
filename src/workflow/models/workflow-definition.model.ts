/* Nombres descriptivos para estados y eventos del flujo. */
export type WorkflowEventName = string;
export type WorkflowStateName = string;

export interface StepFieldSchema {
  name: string; // Clave del dato (ej. "amount")
  label: string; // Etiqueta visible para el usuario
  type: 'text' | 'number' | 'select' | 'boolean'; // Tipo de control
  required?: boolean; // Indica si es obligatorio
  options?: string[]; // Opciones si el tipo es "select"
}

export interface WorkflowTransitionRule {
  from: WorkflowStateName; // Estado actual requerido
  event: WorkflowEventName; // Evento disparado
  to: WorkflowStateName; // Estado siguiente si pasa la validación
  requiredFields?: string[]; // Campos obligatorios antes de avanzar
  guard?: (
    context: Record<string, unknown>,
    payload: Record<string, unknown>,
  ) => boolean; // Guarda: función que devuelve true si se cumple la condición de negocio
}

export interface WorkflowDefinition {
  id: string; // Identificador único del flujo
  name: string; // Nombre legible del flujo
  version: number; // Versión del flujo
  initialState: WorkflowStateName; // Estado inicial al crear una instancia
  finalStates?: string[]; // Lista opcional de estados en los que el flujo se considera terminado
  states: WorkflowStateName[]; // Todos los estados válidos del flujo
  transitions: WorkflowTransitionRule[]; // Transiciones permitidas
  stepSchemas?: Record<WorkflowStateName, StepFieldSchema[]>; // Campos por estado
}
