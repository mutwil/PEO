import { record, tableQuery, integer } from "../../../utils/requestValidation"
import { apiInputError } from "../../../utils/apiInputError"
import type { NextApiRequest, NextApiResponse } from 'next'

import { getGeneAnnotationsPage, getMapmanSubbinsPage } from '../../../utils/geneAnnotations'

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  switch (req.method) {
    case "GET":
      try {
        record(req.query, ["level1Bin", "pageIndex", "pageSize", "queryFilter", "sortByObject"])
        const level1BinIn = req.query.level1Bin
        const {pageIndex, pageSize, queryFilter, sortByObject} = tableQuery(req.query, ["label", "name", "details.desc"])
        let genePage
        if (level1BinIn !== undefined) {
          const level1Bin = integer(level1BinIn, "level1Bin", 0, 999)
          genePage = await getMapmanSubbinsPage({
            level1Bin,
            pageIndex,
            pageSize,
            queryFilter,
            sortByObject,
          })
        } else {
          genePage = await getGeneAnnotationsPage({
            type: "MAPMAN",
            pageIndex,
            pageSize,
            queryFilter,
            sortByObject,
          })
        }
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
