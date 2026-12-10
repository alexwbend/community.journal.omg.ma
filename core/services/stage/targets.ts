// Issues named on an enricher's command line, `<edition>/<number> …` ("ar/6922 ar-conventions/12"):
// an enricher given some processes exactly those, one at a time, whatever their state and its run
// mode, so a chosen set can be pushed through the stages by hand. Without any it runs as a stage.
import { isEdition, type Edition } from "../../sources/sgg.gov.ma/editions"

export interface Target {
    language: Edition // the edition key: Issue.language
    number: string
}

export function targets(args: string[] = process.argv.slice(2)): Target[] {
    return args.map((argument) => {
        const slash = argument.indexOf("/")
        const language = argument.slice(0, slash)
        const number = argument.slice(slash + 1)
        if (slash < 0 || !isEdition(language) || !/^[\w-]+$/.test(number)) throw new Error(`not <edition>/<number>: ${JSON.stringify(argument)}`)
        return { language, number }
    })
}
