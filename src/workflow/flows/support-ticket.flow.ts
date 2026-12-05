import { WorkflowDefinition } from '../models/workflow-definition.model.js';

/** Definición del flujo de soporte técnico. */
export const SUPPORT_TICKET_FLOW: WorkflowDefinition = {
  id: 'support-ticket', // ID único del flujo
  name: 'Ticket de Soporte Técnico', // Nombre visible del flujo
  version: 1, // Versión de la definición
  initialState: 'OPEN', // Estado inicial al crear instancia
  finalStates: ['RESOLVED', 'CLOSED'], // Estados finales del flujo
  states: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'], // Estados válidos

  transitions: [
    {
      from: 'OPEN', // Estado origen
      event: 'START', // Evento que dispara el cambio
      to: 'IN_PROGRESS', // Estado destino
      requiredFields: ['assignee', 'priority'], // Campos obligatorios para avanzar
      guard: (_context, payload) =>
        ['LOW', 'MEDIUM', 'HIGH'].includes(String(payload.priority)), // Valida prioridad permitida
    },
    {
      from: 'IN_PROGRESS', // Estado origen
      event: 'RESOLVE', // Evento de resolución
      to: 'RESOLVED', // Estado destino final
      requiredFields: ['resolution'], // Detalle obligatorio al resolver
    },
    {
      from: 'IN_PROGRESS', // Estado origen
      event: 'CLOSE', // Evento de cierre
      to: 'CLOSED', // Estado destino final
      requiredFields: ['closeReason'], // Motivo obligatorio al cerrar
    },
  ],

  stepSchemas: {
    OPEN: [
      // Campos del paso OPEN
      {
        name: 'assignee', // Nombre del campo
        label: 'Responsable asignado', // Etiqueta en UI
        type: 'text', // Tipo de control
        required: true, // Campo obligatorio
      },
      {
        name: 'priority', // Nombre del campo
        label: 'Prioridad', // Etiqueta en UI
        type: 'select', // Lista desplegable
        required: true, // Campo obligatorio
        options: ['LOW', 'MEDIUM', 'HIGH'], // Opciones del select
      },
    ],
    IN_PROGRESS: [
      // Campos del paso IN_PROGRESS
      {
        name: 'resolution', // Nombre del campo
        label: 'Detalle de resolución', // Etiqueta en UI
        type: 'text', // Tipo de control
        required: false, // Campo opcional
      },
      {
        name: 'closeReason', // Nombre del campo
        label: 'Motivo de cierre sin resolver', // Etiqueta en UI
        type: 'text', // Tipo de control
        required: false, // Campo opcional
      },
    ],
  },
};
