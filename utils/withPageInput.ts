import type { GetServerSideProps } from "next"
import { integer, InvalidInput, taxid, text } from "./requestValidation"

export function withPageInput(load: GetServerSideProps = async () => ({ props: {} })): GetServerSideProps {
  return async context => {
    try {
      for (const [key, value] of Object.entries(context.query)) {
        text(key, "parameter name", 64)
        if (key === "taxid") taxid(value)
        else if (key === "level1Bin") integer(value, key, 0, 999)
        else if (key === "pageIndex") integer(value, key, 0, 100000)
        else if (key === "pageSize") integer(value, key, 1, 100)
        else text(value, key, 200, key === "searchTerm")
      }
    } catch (error) {
      if (!(error instanceof InvalidInput)) throw error
      context.res.statusCode = 400
      context.res.setHeader("Content-Type", "text/plain; charset=utf-8")
      context.res.end("Bad Request")
      return { props: {} }
    }
    return load(context)
  }
}
