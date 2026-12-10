% The s(CASP) driver: consult a generated program, run its meta-query, and write every answer
% as JSON on stdout - the query's bindings, the model's own atoms and the goals of the proof
% tree, projected to the predicates the compiler declared with backend_predicate/1.
%
%   swipl -q driver.pl program.pl

:- use_module(library(sscasp)).
:- use_module(library(http/json)).
:- initialization(main, main).

main :-
    current_prolog_flag(argv, [File|_]),
    consult(File),
    (   current_predicate(query/3)
    ->  findall(Answer, answer(Answer), Answers)
    ;   Answers = []
    ),
    json_write_dict(current_output, _{answers: Answers}, [width(0)]),
    nl,
    halt.
main :-
    halt(2).

answer(_{n: N, p: P, vars: VarsJson, model: Model, proof: Proof}) :-
    scasp(query(N, P, Vars), [model(M), tree(T)]),
    term_json(Vars, VarsJson),
    findall(TermJson,
            ( member(Term, M),
              ground(Term),
              model_term(Term),
              term_json(Term, TermJson)
            ),
            Model),
    proof_lines(T, Proof).

model_term(Term) :-
    (   Term = not(Inner), compound(Inner)
    ->  compound_name_arguments(Inner, Name, _)
    ;   compound(Term)
    ->  compound_name_arguments(Term, Name, _)
    ;   atom(Term)
    ->  Name = Term
    ),
    backend_predicate(Name).

% The common shapes first: variables, lists, numbers, atoms; anything else is a compound.
term_json(V, J) :-
    (   var(V)
    ->  J = null
    ;   V == []
    ->  J = []
    ;   V = [Head|Tail]
    ->  term_json(Head, HeadJson),
        term_json(Tail, TailJson),
        J = [HeadJson|TailJson]
    ;   number(V)
    ->  J = V
    ;   atom(V)
    ->  J = V
    ;   compound_name_arguments(V, Name, Args),
        maplist(term_json, Args, ArgsJson),
        J = _{f: Name, a: ArgsJson}
    ).

% The proof tree is a list of Goal-Children pairs: keep the goals the compiler declares and
% indent by depth. A `not` subtree is the failure search for the negated goal - it is what the
% absence of a defeat *costs*, not support for the answer - so it is dropped whole: the proof
% shows what the verdict stands on, and the why-not stays the -holds answer itself.
proof_lines(Trees, Lines) :-
    findall(TreeLines,
            ( member(Tree, Trees),
              Tree = Goal-_,
              \+ nmr_goal(Goal),
              proof_line(Tree, 0, TreeLines)
            ),
            Nested),
    append(Nested, Lines).

% The stable-model check's tree ($nmr) is not support for the answer: it holds the dual
% program's atoms, both signs, only to show the model is stable.
nmr_goal(Goal) :-
    (   Goal == '$nmr'
    ;   compound(Goal),
        compound_name_arguments(Goal, Name, _),
        Name == '$nmr'
    ).

proof_line(Goal-Children, Depth, Lines) :-
    (   Goal = not(_)
    ->  Lines = []
    ;   (   interesting_goal(Goal)
        ->  term_string(Goal, Text),
            indent_text(Depth, Text, Line),
            Lines = [Line|Rest],
            Next is Depth + 1
        ;   Lines = Rest,
            Next = Depth
        ),
        findall(ChildLines, (member(Child, Children), proof_line(Child, Next, ChildLines)), Nested),
        append(Nested, Rest)
    ).

interesting_goal(Goal) :-
    (   compound(Goal)
    ->  compound_name_arguments(Goal, Name, _)
    ;   atom(Goal)
    ->  Name = Goal
    ),
    backend_predicate(Name).

indent_text(Depth, Text, Line) :-
    length(Indent, Depth),
    maplist(=( '  '), Indent),
    append(Indent, [Text], Parts),
    atomic_list_concat(Parts, Line).
