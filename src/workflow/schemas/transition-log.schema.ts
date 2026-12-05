import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type {
  WorkflowEventName,
  WorkflowStateName,
} from '../models/workflow-definition.model.js';

/* Tipo documento hidratado de Mongoose para los registros de auditoría de transiciones. */
export type TransitionLogDocument = HydratedDocument<TransitionLogSchemaEntity>;

/**
 * Representa cada movimiento registrado en la colección `transition_logs`.
 * Deshabilitamos `updatedAt` porque un log de auditoría es un historial inmutable
 * del momento en que ocurrió la transición (`timestamp`).
 */
@Schema({
  collection: 'transition_logs',
  timestamps: { createdAt: 'timestamp', updatedAt: false },
})
export class TransitionLogSchemaEntity {
  /* ID único del registro de auditoría (UUID generado al despachar el evento). */
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: String, required: true, trim: true, index: true })
  instanceId: string; // ID de la instancia de flujo a la que pertenece este movimiento

  @Prop({ type: String, required: true, trim: true })
  fromState: WorkflowStateName; // Estado origen previo a la transición

  @Prop({ type: String, required: true, trim: true })
  toState: WorkflowStateName; // Estado destino al que avanzó la instancia

  @Prop({ type: String, required: true, trim: true })
  event: WorkflowEventName; // Evento que disparó el cambio (ej. "SUBMIT", "APPROVE")

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  payload: Record<string, unknown>; // Snapshot de los datos enviados en el evento

  timestamp?: Date; // Fecha y hora exacta en que se registró la transición
}

export const TransitionLogSchema = SchemaFactory.createForClass(
  TransitionLogSchemaEntity,
);

/* Índice compuesto para listar el historial de una instancia en orden cronológico. */
TransitionLogSchema.index({ instanceId: 1, timestamp: 1 });
