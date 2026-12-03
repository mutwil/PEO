import { record, taxid, text, InvalidInput } from "../../../utils/requestValidation"
import { apiInputError } from "../../../utils/apiInputError"
import { NextApiRequest, NextApiResponse } from "next";
import { getSampleAnnotations } from "../../../utils/sampleAnnotations";

export enum Metric {
  AVG_TPM = "avg_tpm",
  MED_TPM = "med_tpm",
  SPM = "spm",
  SPM_MED = "spm_med",
}

export interface GeneUnit {
  taxid: number;
  label: string;
}

export interface PostPayload {
  genes: GeneUnit[];
  metric?: Metric;
}

export interface AnnotationMap {
  [key: string]: number;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    /**
     * Non-standard POST request, to pass potentially large body as parameter
     */
    case "POST":
      try {
        record(req.query, [])
        const body = record(req.body, ["genes", "metric"])
        if (!Array.isArray(body.genes) || body.genes.length > 200) {
          throw new InvalidInput("genes must be an array of at most 200 genes")
        }
        const genes = body.genes.map(value => {
          const gene = record(value, ["taxid", "label"])
          if (typeof gene.taxid !== "number") throw new InvalidInput("taxid must be a number")
          return { taxid: taxid(gene.taxid), label: text(gene.label, "label") }
        })
        const metric = body.metric === undefined ? Metric.AVG_TPM : body.metric as Metric
        if (!Object.values(Metric).includes(metric)) throw new InvalidInput("Invalid heatmap metric")
        const payload: PostPayload = { genes, metric }
        const projection = ["_id", "label", payload.metric as string];
        const annotationMaps: AnnotationMap[] = await Promise.all(
          payload.genes.map(async gene => {
            const result = await getSampleAnnotations(gene.taxid, gene.label, "PO", projection)
            return result.reduce((acc, curr) => {
              acc[curr.label] = curr[payload.metric as string];
              return acc;
            }, {});
          })
        );
        res.status(200).json(annotationMaps);
      } catch (error) {
        return apiInputError(res, error);
      }
      break;

    default:
      console.log("Method not available for this endpoint");
      res.status(405).json({ error: "Method not available for this endpoint" });
  }
}
