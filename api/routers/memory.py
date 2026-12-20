from typing import Annotated
from fastapi import APIRouter, Path
from pydantic import BaseModel, Field
from harness import knowledge

router=APIRouter(prefix="/api/protected/memory")
Space=Annotated[str,Path(pattern=r"^[a-f0-9]{32}$")]


class Decision(BaseModel):
    text: str=Field(min_length=1,max_length=480)


@router.get("/{space}")
def history(space:Space):
    return knowledge.inspect(space)


@router.post("/{space}")
def remember(space:Space,decision:Decision):
    knowledge.decide(space,decision.text)
    return knowledge.inspect(space)


@router.delete("/{space}")
def forget(space:Space):
    knowledge.clear(space)
    return knowledge.inspect(space)
