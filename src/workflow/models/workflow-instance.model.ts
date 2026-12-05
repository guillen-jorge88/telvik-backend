// En proyectos con ESM (ES Modules) y TypeScript moderno, al importar archivos
// locales relativos se suele escribir la extensión ".js" aunque el archivo sea ".ts".
import { WorkflowStateName } from './workflow-definition.model.js';

// Record<string, unknown> significa "un objeto con llaves de texto y valores de tipo desconocido".
// Usamos "unknown" en vez de "any" porque obliga a validar o convertir el dato antes de usarlo,
// lo cual es más seguro que usar "any" a ciegas.
export interface WorkflowInstance {
  id: string; // ID único de esta ejecución/trámite (ej. un UUID)
  definitionId: string; // A qué definición pertenece esta instancia
  definitionVersion: number; // Qué versión de la definición se está usando
  currentState: WorkflowStateName; // En qué estado está parada la solicitud hoy
  context: Record<string, unknown>; // Datos acumulados a lo largo de los pasos
  createdAt: string; // Fecha de creación en formato ISO (texto estándar de fecha/hora)
  updatedAt: string; // Última vez que cambió de estado o contexto
}