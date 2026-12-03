import { record, tableQuery, text, objectId, InvalidInput } from "../../../../utils/requestValidation"
import { apiInputError } from "../../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'
import { Types } from "mongoose"
const ObjectId = Types.ObjectId

import { getOrganSpecificSasByMean, getOrganSpecificSasByMedian } from '../../../../utils/sampleAnnotations'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    case "GET":
      try {
        record(req.query, ["poLabel", "speciesId", "variant", "pageIndex", "pageSize", "queryFilter", "sortByObject"])
        const poLabel = text(req.query.poLabel, "poLabel")
        const speciesId = new ObjectId(objectId(req.query.speciesId, "speciesId"))
        const variant = req.query.variant
        if (variant !== undefined && variant !== "mean" && variant !== "median") {
          throw new InvalidInput("variant must be mean or median")
        }
        const {pageIndex, pageSize, queryFilter, sortByObject} = tableQuery(req.query, ["species.name", "gene.label", "spm", "spm_med", "med_tpm", "avg_tpm", "mapman_annotations", "samples"])

        const genePage = variant === "median" ?
          await getOrganSpecificSasByMedian({
            poLabel: poLabel as string,
            speciesId,
            pageIndex,
            pageSize,
            queryFilter,
            sortByObject,
          })
        :
          await getOrganSpecificSasByMean({
            poLabel: poLabel as string,
            speciesId,
            pageIndex,
            pageSize,
            queryFilter,
            sortByObject,
          })

        if (pageIndex < 0 || pageIndex > genePage.pageTotal) {
          return res.status(400).json({
            error: `${pageIndex} is an invalid pageIndex`
          })
        }
        res.status(200).json(genePage)
      } catch (error) {
        return apiInputError(res, error)
      }
      break
    default:
      console.log("Method not available for this endpoint")
      res.status(405).json({error: "Method not available for this endpoint"})
  }
}
