//! The ready-made requests the connector offers an AI app (MCP prompts),
//! which apps show as commands to choose: a content analysis, a reflexive
//! thematic analysis, a grounded theory, a discourse analysis, and going on
//! with the one in progress. Each is one
//! message in the person's name, telling the app to work with the analysis
//! tools instead of improvising a method of its own.

use serde_json::{Value, json};

const CONTENT: &str = "analise-de-conteudo";
const THEMATIC: &str = "analise-tematica";
const GROUNDED: &str = "teoria-fundamentada";
const DISCOURSE: &str = "analise-do-discurso";
const CONTINUE: &str = "continuar-analise";

const WORK: &str = "Depois chame next_step, faça você mesmo o que a etapa pede, lendo todo o material dela, e entregue a resposta com submit_step, que já traz a etapa seguinte. \
Quando uma etapa vier em partes, leia todas com read_step antes de responder. Quando nenhuma etapa estiver pronta, chame next_step de novo. \
Continue até o labiia_quali dizer que a análise terminou, foi pausada ou parou.";

const PROPOSED: &str = "No fim, diga onde estão os resultados. Códigos e codificações são só propostas, que eu aprovo no labiia_quali: não diga que o projeto foi alterado.";

/// `prompts/list`.
pub fn list() -> Value {
    let question = json!([{ "name": "pergunta", "title": "Pergunta de pesquisa", "description": "A pergunta de pesquisa que a análise deve responder.", "required": false }]);
    json!({ "prompts": [
        {
            "name": CONTENT,
            "title": "Análise de conteúdo",
            "description": "Faz uma análise de conteúdo dos documentos do projeto aberto no labiia_quali, em três rodadas independentes.",
            "arguments": question,
        },
        {
            "name": THEMATIC,
            "title": "Análise temática reflexiva",
            "description": "Faz uma análise temática reflexiva dos documentos do projeto aberto no labiia_quali, com leitura rival e avaliações.",
            "arguments": question,
        },
        {
            "name": GROUNDED,
            "title": "Teoria fundamentada",
            "description": "Faz uma teoria fundamentada dos documentos do projeto aberto no labiia_quali, com codificação em ondas, comparação constante e contestação.",
            "arguments": question,
        },
        {
            "name": DISCOURSE,
            "title": "Análise do discurso",
            "description": "Faz uma análise do discurso, na linha de Fairclough, dos documentos do projeto aberto no labiia_quali, com contestação das teses.",
            "arguments": question,
        },
        {
            "name": CONTINUE,
            "title": "Continuar a análise",
            "description": "Continua a análise em andamento no labiia_quali, da etapa em que ela está.",
        },
    ] })
}

/// `prompts/get`: the message of one of them, or why there is none.
pub fn get(params: &Value) -> Result<Value, String> {
    let name = params["name"].as_str().unwrap_or("");
    let question = params["arguments"]["pergunta"].as_str().map(str::trim).filter(|q| !q.is_empty());
    let (description, text) = match name {
        CONTENT => (
            "Análise de conteúdo no labiia_quali",
            start(
                "uma análise de conteúdo",
                "content",
                question,
                "uma para cada rodada (rodada-1, rodada-2 e rodada-3) e uma para a preparação (preparo)",
            ),
        ),
        THEMATIC => (
            "Análise temática reflexiva no labiia_quali",
            start(
                "uma análise temática reflexiva",
                "thematic",
                question,
                "uma para a preparação (preparo), uma para a análise principal (principal), uma para a leitura rival (rival) e uma para as avaliações (avaliador)",
            ),
        ),
        GROUNDED => (
            "Teoria fundamentada no labiia_quali",
            start(
                "uma teoria fundamentada",
                "grounded",
                question,
                "uma para a preparação (preparo), uma para a análise principal (principal), uma para a leitura cega da profundidade deep (rival) e uma para a contestação (avaliador)",
            ),
        ),
        DISCOURSE => (
            "Análise do discurso no labiia_quali",
            start(
                "uma análise do discurso, na linha de Fairclough,",
                "discourse",
                question,
                "uma para a preparação (preparo), uma para a análise principal (principal) e uma para a contestação (avaliador)",
            ),
        ),
        CONTINUE => (
            "Continuar a análise em andamento no labiia_quali",
            format!(
                "Continue a análise em andamento no labiia_quali, com as ferramentas dele. Não comece outra com start_analysis. {} \
Se você já usava um nome de conversa (conversation), use o mesmo. Se não houver análise em andamento, diga isso e pergunte o que quero fazer.\n\n{PROPOSED}",
                WORK.replacen("Depois chame", "Chame", 1)
            ),
        ),
        _ => return Err(format!("Unknown prompt: {name}")),
    };
    Ok(json!({ "description": description, "messages": [{ "role": "user", "content": { "type": "text", "text": text } }] }))
}

fn start(what: &str, kind: &str, question: Option<&str>, parts: &str) -> String {
    let asked = match question {
        Some(q) => format!("A pergunta de pesquisa é: {q}"),
        None => "Antes de começar, pergunte qual é a minha pergunta de pesquisa e espere a resposta.".to_string(),
    };
    format!(
        "Faça {what} dos documentos do projeto aberto no labiia_quali, com as ferramentas dele. {asked}\n\n\
Comece com start_analysis, com kind \"{kind}\" e a pergunta de pesquisa nas minhas palavras. {WORK}\n\n\
Se você puder usar subagentes ou conversas separadas, use {parts}, para que as partes fiquem independentes. \
Cada conversa usa sempre o seu nome em conversation, ao chamar next_step, read_step e submit_step. Se não puder, faça todas as etapas nesta conversa, sem nome.\n\n{PROPOSED}"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(params: Value) -> String {
        let got = get(&params).unwrap();
        assert_eq!(got["messages"].as_array().unwrap().len(), 1);
        assert_eq!(got["messages"][0]["role"], "user");
        got["messages"][0]["content"]["text"].as_str().unwrap().to_string()
    }

    #[test]
    fn every_prompt_listed_can_be_asked_for() {
        let listed = list();
        let names: Vec<&str> = listed["prompts"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert_eq!(names, [CONTENT, THEMATIC, GROUNDED, DISCOURSE, CONTINUE]);
        for p in listed["prompts"].as_array().unwrap() {
            assert!(!p["title"].as_str().unwrap().is_empty() && !p["description"].as_str().unwrap().is_empty());
            assert!(text(json!({ "name": p["name"] })).contains("next_step"));
        }
        assert_eq!(listed["prompts"][0]["arguments"][0]["required"], false);
        assert!(listed["prompts"][4].get("arguments").is_none());
    }

    #[test]
    fn the_question_is_used_when_given_and_asked_for_when_not() {
        let given = text(json!({ "name": CONTENT, "arguments": { "pergunta": "  Como estudam?  " } }));
        assert!(given.contains("A pergunta de pesquisa é: Como estudam?\n"), "{given}");
        assert!(!given.contains("espere a resposta"));
        for arguments in [json!({}), json!({ "pergunta": "  " }), Value::Null] {
            assert!(text(json!({ "name": THEMATIC, "arguments": arguments })).contains("espere a resposta"));
        }
    }

    /// The names a conversation gives itself and the tools' own values are
    /// only understood when written exactly as the tools say.
    #[test]
    fn the_prompts_use_the_names_the_tools_know() {
        let specs: Value = serde_json::from_str(include_str!("../../../src/renderer/utils/ai/tool-specs.json")).unwrap();
        let spec = |name: &str| specs.as_array().unwrap().iter().find(|t| t["name"] == name).unwrap_or_else(|| panic!("{name}")).clone();
        let next = spec("next_step")["description"].as_str().unwrap().to_string();
        let content = text(json!({ "name": CONTENT }));
        let thematic = text(json!({ "name": THEMATIC }));
        let grounded = text(json!({ "name": GROUNDED }));
        let discourse = text(json!({ "name": DISCOURSE }));
        for (prompt, parts) in [
            (&content, &["rodada-1", "rodada-2", "rodada-3", "preparo"][..]),
            (&thematic, &["preparo", "principal", "rival", "avaliador"][..]),
            (&grounded, &["preparo", "principal", "rival", "avaliador"][..]),
            (&discourse, &["preparo", "principal", "avaliador"][..]),
        ] {
            for part in parts {
                assert!(prompt.contains(part) && next.contains(part), "{part}");
            }
        }
        let kinds = spec("start_analysis")["schema"]["properties"]["kind"]["enum"].clone();
        assert_eq!(kinds, json!(["content", "thematic", "grounded", "discourse"]));
        assert!(content.contains("kind \"content\"") && thematic.contains("kind \"thematic\""));
        assert!(grounded.contains("kind \"grounded\"") && discourse.contains("kind \"discourse\""));
        // The discourse analysis has no rival reading, so none is asked for.
        assert!(!discourse.contains("rival"));
        for tool in ["read_step", "submit_step"] {
            spec(tool);
            assert!(content.contains(tool));
        }
    }

    #[test]
    fn an_unknown_prompt_is_refused() {
        assert!(get(&json!({ "name": "outra" })).is_err());
        assert!(get(&Value::Null).is_err());
    }
}
