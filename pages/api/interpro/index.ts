import { record, tableQuery } from "../../../utils/requestValidation"
import { apiInputError } from "../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'

import { getGeneAnnotationsPage } from '../../../utils/geneAnnotations'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    case "GET":
      try {
        record(req.query, ["pageIndex", "pageSize", "queryFilter", "sortByObject"])

        const {pageIndex, pageSize, queryFilter, sortByObject} = tableQuery(req.query, ["label", "name", "details.go_terms"])
        const genePage = await getGeneAnnotationsPage({
          type: "INTERPRO",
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
